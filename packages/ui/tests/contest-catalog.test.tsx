import { act, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type AccountAccess,
  type ContestSession,
  type ContestSummary,
  problemId,
  providerError,
  runId,
  type UserIdentity,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { ContestsView } from "@better-judge/ui/screens";

import { formatShortDate } from "../src/screens/parts/format.ts";
import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
  TEST_USER,
} from "./support/mock-provider.ts";

it("groups future, active and closed contests, keeping links with and without a session", async () => {
  const ref = (contestId: string) => ({ instance: TEST_INSTANCE, contestId });
  const startsAt = Date.now() + 86_400_000;
  const earlier = startsAt - 120_000;
  const contests: readonly ContestSummary[] = [
    { ref: ref("1"), title: "Без даты" },
    { ref: ref("2"), title: "Начнётся позже", startsAt },
    { ref: ref("3"), title: "Закрытый", endsAt: Date.now() - 10_000 },
    { ref: ref("4"), title: "Скорее начнётся", startsAt: earlier },
  ];
  const provider = createMockProvider({
    catalog: () => Promise.resolve({ load: () => Promise.resolve(contests) }),
  });
  const app = createContestApp({ provider, instance: TEST_INSTANCE });
  app.setSession(createMockSession({ ref: ref("4") }));
  render(
    <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
      <ContestsView />
    </ContestAppProvider>,
  );
  const upcoming = within(await screen.findByRole("region", { name: "Предстоящие" }));
  const links = upcoming.getAllByRole("link");
  expect(links.map((link) => link.textContent)).toEqual(["Скорее начнётся", "Начнётся позже"]);
  expect(upcoming.getByText(formatShortDate(startsAt))).toBeInTheDocument();
  expect(links[0]).toHaveAttribute("href", "/ejudge/4");
  expect(links[1]).toHaveAttribute("href", "/ejudge/login?contestId=2&next=%2Fejudge%2F2");
  expect(within(screen.getByRole("region", { name: "Идут" })).getByRole("link")).toHaveTextContent(
    "Без даты",
  );
  expect(
    within(screen.getByRole("region", { name: "Закрыты" })).getByRole("link"),
  ).toHaveTextContent("Закрытый");
  app.dispose();
});

it("loads an account row immediately and counts only problems in the confirmed variant", async () => {
  const ref = TEST_CONTEST_REF;
  const mine = { id: problemId("1"), shortName: "A", title: "Своя" };
  const other = { id: problemId("2"), shortName: "B", title: "Чужая" };
  const unsent = [
    { id: problemId("3"), shortName: "2" },
    { id: problemId("4"), shortName: "7", title: "Без посылок" },
    { id: problemId("5"), shortName: "C" },
  ];
  const base = createMockSession();
  const ready = Promise.withResolvers<boolean>();
  const slow = { ...ref, contestId: "999" };
  const session = {
    ...base,
    status: () =>
      Promise.resolve({
        ref,
        title: "На судье",
        problems: [mine, other, ...unsent],
        languages: [],
      }),
    runs: () =>
      Promise.resolve([
        { id: runId("7"), problemId: mine.id, submittedAt: 1, verdict: { kind: "OK" as const } },
        { id: runId("8"), problemId: mine.id, submittedAt: 2, verdict: { kind: "WA" as const } },
        {
          id: runId("9"),
          problemId: other.id,
          submittedAt: 1,
          verdict: { kind: "OK" as const },
        },
      ]),
    variant: { load: () => Promise.resolve([mine.id, ...unsent.map((problem) => problem.id)]) },
    deadlines: {
      load: () => Promise.resolve([{ at: Date.now() + 86_400_000, title: "Срок контеста" }]),
    },
  };
  const provider = {
    ...createMockProvider(),
    account: {
      login: () =>
        Promise.resolve({
          user: TEST_USER,
          catalog: {
            load: () =>
              Promise.resolve([
                { ref: slow, title: "Медленный" },
                { ref, title: "На сайте" },
              ]),
          },
          enter: async (id: string) => {
            if (id === slow.contestId) {
              await ready.promise;
              throw new Error("unavailable");
            }
            return session;
          },
          logout: () => Promise.resolve(),
        }),
    },
  };
  const app = createContestApp({ provider, instance: TEST_INSTANCE });
  await app.account?.login({ login: TEST_USER.login, password: "fixture" });
  render(
    <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
      <ContestsView />
    </ContestAppProvider>,
  );

  expect(await screen.findByRole("link", { name: "На сайте" })).toBeVisible();
  await waitFor(() => {
    expect(app.queryClient.isFetching()).toBe(1);
  });
  const taskPlaceholders = screen.getAllByRole("status", { name: "Загрузка задач" });
  expect(taskPlaceholders).toHaveLength(2);
  for (const placeholder of taskPlaceholders) {
    expect(placeholder.childElementCount).toBe(1);
    expect(placeholder.nextElementSibling).toHaveAttribute("data-bj-result-skeleton");
  }
  expect(screen.queryByText("0 / 4")).toBeNull();
  expect(screen.queryByRole("heading", { name: "Без расписания" })).toBeNull();
  ready.resolve(true);
  expect(await screen.findByText("Прогресс недоступен")).toBeVisible();
  expect(screen.queryByRole("status", { name: "Загрузка задач" })).toBeNull();
  expect(screen.queryByText("Без расписания")).toBeNull();
  expect(screen.getByRole("link", { name: "На сайте" })).not.toHaveAttribute("title");
  expect(screen.getByRole("link", { name: /Задача A\. Своя/u })).toHaveTextContent("WA");
  expect(await screen.findByText("0 / 4")).toBeVisible();
  const noRuns = screen.getAllByRole("link", { name: /: Нет посылок$/u });
  expect(noRuns.map((link) => link.textContent)).toEqual(["2", "7", "C"]);
  expect(screen.getByRole("link", { name: "Задача 7. Без посылок: Нет посылок" })).toHaveAttribute(
    "title",
    "7. Без посылок: Нет посылок",
  );
  expect(screen.getByRole("link", { name: "На сайте" })).toBeVisible();
  expect(screen.getByRole("link", { name: /Задача A\. Своя/u })).toBeVisible();
  expect(screen.queryByRole("link", { name: /Задача B/u })).toBeNull();
  expect(screen.getByTitle("Срок контеста")).toBeVisible();
  app.dispose();
});

const advance = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

describe("catalog row retries", () => {
  const ref = TEST_CONTEST_REF;
  const title = "Контест с прогрессом";
  const contests = [{ ref, title }];
  const credentials = { login: TEST_USER.login, password: "fixture" };
  const problem = { id: problemId("1"), shortName: "A", title: "Тестовая задача" };
  const successfulStatus = { ref, title, problems: [problem], languages: [] };
  const timeout = () => providerError({ kind: "timeout", retryable: true }, null);

  const fixture = async (
    status: ContestSession["status"],
    catalog: readonly ContestSummary[] = contests,
  ) => {
    const secondUser = { id: "another-user", login: "other", displayName: "Другой участник" };
    const runs = vi.fn(() => Promise.resolve([]));
    const enter = vi.fn((id: string, user: UserIdentity) =>
      Promise.resolve({
        ...createMockSession({ ref: { ...ref, contestId: id }, user }),
        catalogStatus: user === TEST_USER ? status : () => Promise.resolve(successfulStatus),
        runs,
      }),
    );
    const login = vi.fn<AccountAccess["login"]>((_instance, input) => {
      const user = input.login === credentials.login ? TEST_USER : secondUser;
      return Promise.resolve({
        user,
        catalog: { load: () => Promise.resolve(catalog) },
        enter: (id) => enter(id, user),
        logout: () => Promise.resolve(),
      });
    });
    const app = createContestApp({
      provider: { ...createMockProvider(), account: { login } },
      instance: TEST_INSTANCE,
    });
    await app.account?.login(credentials);
    const mounted = render(
      <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
        <ContestsView />
      </ContestAppProvider>,
    );
    return { app, enter, login, mounted, runs, secondUser };
  };

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("recovers on the third attempt after honoring Retry-After and increasing the backoff", async () => {
    const limited = Object.assign(
      providerError({ kind: "rateLimited", retryable: true }, null, { httpStatus: 429 }),
      { retryAfterMs: 1500 },
    );
    const status = vi
      .fn<ContestSession["status"]>()
      .mockRejectedValueOnce(limited)
      .mockRejectedValueOnce(timeout())
      .mockResolvedValue(successfulStatus);
    const { app, enter, login, runs } = await fixture(status);
    await advance(5);
    expect(screen.getByRole("status", { name: "Загрузка задач" })).toBeVisible();
    await advance(1494);
    expect(status).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(status).toHaveBeenCalledTimes(2);
    await advance(1999);
    expect(status).toHaveBeenCalledTimes(2);
    await advance(5);
    expect(status).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("link", { name: /Задача A/u })).toBeVisible();
    expect(enter).toHaveBeenCalledTimes(1);
    expect(login).toHaveBeenCalledTimes(1);
    expect(runs).toHaveBeenCalledTimes(1);
    app.dispose();
  });

  it("stops after three failed reads and retains the final cause in the query", async () => {
    const final = providerError({ kind: "timeout", retryable: true }, null, { timeoutMs: 4000 });
    const status = vi
      .fn<ContestSession["status"]>()
      .mockRejectedValueOnce(timeout())
      .mockRejectedValueOnce(timeout())
      .mockRejectedValue(final);
    const { app, runs } = await fixture(status);
    await advance(60_000);
    expect(status).toHaveBeenCalledTimes(3);
    expect(runs).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Прогресс недоступен")).toBeVisible();
    expect(
      app.queryClient
        .getQueryCache()
        .findAll()
        .find(({ queryKey }) => queryKey.includes("catalogPreview"))?.state.error,
    ).toBe(final);
    app.dispose();
  });

  it.each([
    providerError({ kind: "forbidden", retryable: false }, null, { httpStatus: 403 }),
    providerError({ kind: "protocol", retryable: false }, "invalid reply"),
    providerError({ kind: "offline", retryable: false }, null),
  ])("does not retry the permanent failure %s", async (failure) => {
    const status = vi.fn<ContestSession["status"]>().mockRejectedValue(failure);
    const { app } = await fixture(status);
    await advance(60_000);
    expect(screen.getByText("Прогресс недоступен")).toBeVisible();
    expect(status).toHaveBeenCalledTimes(1);
    app.dispose();
  });

  it("shares the status attempt budget with the existing session recovery", async () => {
    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    const status = vi
      .fn<ContestSession["status"]>()
      .mockRejectedValueOnce(timeout())
      .mockRejectedValueOnce(expired)
      .mockRejectedValue(timeout());
    const { app, enter, login } = await fixture(status);
    await advance(60_000);
    expect(screen.getByText("Прогресс недоступен")).toBeVisible();
    expect(status).toHaveBeenCalledTimes(3);
    expect(enter).toHaveBeenCalledTimes(2);
    expect(login).toHaveBeenCalledTimes(1);
    app.dispose();
  });

  it("cancels the delay and never opens rows queued after unmounting", async () => {
    const status = vi.fn<ContestSession["status"]>().mockRejectedValue(timeout());
    const catalog = Array.from({ length: 4 }, (_, i) => ({
      ref: { ...ref, contestId: String(i + 1) },
      title: String(i + 1),
    }));
    const { app, enter, mounted } = await fixture(status, catalog);
    await advance(10);
    expect(enter).toHaveBeenCalledTimes(2);
    expect(status).toHaveBeenCalledTimes(2);
    mounted.unmount();
    await advance(60_000);
    expect(enter).toHaveBeenCalledTimes(2);
    expect(status).toHaveBeenCalledTimes(2);
    app.dispose();
  });

  it("does not retry a row belonging to the former account", async () => {
    const status = vi.fn<ContestSession["status"]>().mockRejectedValue(timeout());
    const { app, enter, secondUser } = await fixture(status);
    await advance(10);
    expect(status).toHaveBeenCalledTimes(1);
    await act(async () => {
      await app.account?.login({ ...credentials, login: secondUser.login });
    });
    await advance(60_000);
    expect(status).toHaveBeenCalledTimes(1);
    expect(enter.mock.calls.map(([, user]) => user)).toEqual([TEST_USER, secondUser]);
    expect(screen.getByRole("link", { name: /Задача A/u })).toBeVisible();
    app.dispose();
  });
});
