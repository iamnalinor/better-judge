import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type AccountAccess,
  type ContestSession,
  type ContestSummary,
  formatMoscowDeadline,
  problemId,
  providerError,
  type RetryCatalogStatus,
  runId,
  type UserIdentity,
} from "@better-judge/contract";
import { ContestAppProvider, contestQueryKeys, createContestApp } from "@better-judge/ui";
import { ContestsView } from "@better-judge/ui/screens";

import { receiptKey, refreshProblemResult } from "../src/screens/parts/refresh-problem-result.ts";
import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
  TEST_USER,
} from "./support/mock-provider.ts";

it("orders one catalog strictly by contest ID ascending and keeps links with and without a session", async () => {
  const ref = (contestId: string) => ({ instance: TEST_INSTANCE, contestId });
  const now = Date.now();
  const day = 86_400_000;
  const contests: readonly ContestSummary[] = [
    { ref: ref("6"), title: "Недавно закрытый", endsAt: now - day },
    { ref: ref("2"), title: "Дальний дедлайн", endsAt: now + 4 * day },
    { ref: ref("3"), title: "Давно закрытый", endsAt: now - 4 * day },
    { ref: ref("4"), title: "Ближний дедлайн", startsAt: now + day, endsAt: now + 2 * day },
    { ref: ref("5"), title: "Скоро начнётся", startsAt: now + day },
    { ref: ref("1"), title: "Без даты" },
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
  expect(await screen.findByText("Дедлайн")).toBeInTheDocument();
  const links = screen.getAllByRole("link");
  expect(links.map((link) => link.textContent)).toEqual([
    "Без даты",
    "Дальний дедлайн",
    "Давно закрытый",
    "Ближний дедлайн",
    "Скоро начнётся",
    "Недавно закрытый",
  ]);
  expect(screen.getByText(formatMoscowDeadline(now + 2 * day, "short"))).toBeInTheDocument();
  expect(screen.queryByText(formatMoscowDeadline(now + day, "short"))).not.toBeInTheDocument();
  expect(links[3]).toHaveAttribute("href", "/ejudge/contests/4");
  expect(links[1]).toHaveAttribute(
    "href",
    "/ejudge/login?contestId=2&next=%2Fejudge%2Fcontests%2F2",
  );
  expect(screen.getAllByRole("heading")).toHaveLength(1);
  app.dispose();
});

it("orders contests with one deadline by contest number, whatever order the provider used", async () => {
  const ref = (contestId: string) => ({ instance: TEST_INSTANCE, contestId });
  const endsAt = Date.now() + 2 * 86_400_000;
  const contests: readonly ContestSummary[] = [
    { ref: ref("104"), title: "Сто четвёртый", endsAt },
    { ref: ref("final"), title: "Без номера", endsAt },
    { ref: ref("12"), title: "Двенадцатый", endsAt },
    { ref: ref("77"), title: "Семьдесят седьмой", endsAt },
  ];
  const provider = createMockProvider({
    catalog: () => Promise.resolve({ load: () => Promise.resolve(contests) }),
  });
  const app = createContestApp({ provider, instance: TEST_INSTANCE });
  render(
    <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
      <ContestsView />
    </ContestAppProvider>,
  );
  expect(await screen.findByText("Дедлайн")).toBeInTheDocument();
  // Numbered contests by number, a contest without a number after them by text.
  expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual([
    "Двенадцатый",
    "Семьдесят седьмой",
    "Сто четвёртый",
    "Без номера",
  ]);
  app.dispose();
});

it("shows the empty caption only after a successful catalog response", async () => {
  const catalog = Promise.withResolvers<readonly ContestSummary[]>();
  const provider = createMockProvider({
    catalog: () => Promise.resolve({ load: () => catalog.promise }),
  });
  const app = createContestApp({ provider, instance: TEST_INSTANCE });
  render(
    <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
      <ContestsView />
    </ContestAppProvider>,
  );
  expect(screen.getByRole("status", { name: "Загрузка контестов" })).toBeVisible();
  expect(screen.queryByText("Пока нет :(")).not.toBeInTheDocument();
  catalog.resolve([]);
  expect(await screen.findByText("Пока нет :(")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Контесты" }).nextElementSibling).toBe(
    screen.getByText("Пока нет :("),
  );
  expect(screen.queryByText("Дедлайн")).not.toBeInTheDocument();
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
  expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual([
    "Медленный",
    "На сайте",
  ]);
  expect(screen.queryByRole("heading", { name: "Без расписания" })).toBeNull();
  ready.resolve(true);
  expect(await screen.findByText("Не удалось выполнить запрос: Error: unavailable")).toBeVisible();
  expect(screen.getAllByRole("link")[0]).toHaveTextContent("Медленный");
  expect(screen.queryByRole("status", { name: "Загрузка задач" })).toBeNull();
  expect(screen.queryByText("Без расписания")).toBeNull();
  expect(screen.getByRole("link", { name: "На сайте" })).toHaveAttribute("title", "На сайте");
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

const contestTitles = () => screen.getAllByRole("link").map((link) => link.textContent);

it("updates the judged contest on return while the other catalog row is still fresh", async () => {
  const ref = TEST_CONTEST_REF;
  const otherRef = { ...ref, contestId: "999" };
  const problem = { id: problemId("1"), shortName: "A", title: "Своя" };
  const run = {
    id: runId("7"),
    problemId: problem.id,
    submittedAt: 1,
    verdict: { kind: "OK" as const },
  };
  const loadRuns = vi
    .fn<ContestSession["runs"]>()
    .mockResolvedValueOnce([])
    .mockResolvedValue([run]);
  const otherRuns = vi.fn<ContestSession["runs"]>().mockResolvedValue([]);
  const makeSession = (ref: ContestSummary["ref"], runs: ContestSession["runs"]) => ({
    ...createMockSession({
      ref,
      status: () =>
        Promise.resolve({ ref, title: ref.contestId, problems: [problem], languages: [] }),
    }),
    runs,
  });
  const first = makeSession(ref, loadRuns);
  const other = makeSession(otherRef, otherRuns);
  const provider = {
    ...createMockProvider(),
    account: {
      login: (): ReturnType<AccountAccess["login"]> =>
        Promise.resolve({
          user: TEST_USER,
          catalog: {
            load: () =>
              Promise.resolve([
                { ref, title: "Первый" },
                { ref: otherRef, title: "Другой" },
              ]),
          },
          enter: (id) => Promise.resolve(id === ref.contestId ? first : other),
          logout: () => Promise.resolve(),
        }),
    },
  };
  const app = createContestApp({ provider, instance: TEST_INSTANCE });
  const catalog = () =>
    render(
      <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
        <ContestsView />
      </ContestAppProvider>,
    );
  try {
    await app.account?.login({ login: TEST_USER.login, password: "fixture" });
    const mounted = catalog();
    await waitFor(() => {
      expect(screen.getAllByText("0 / 1")).toHaveLength(2);
    });
    mounted.unmount();
    const owner = { ref, userId: TEST_USER.id, version: app.getLogoutEpoch(ref) };
    app.queryClient.setQueryData(receiptKey(owner, run.id), true);
    await refreshProblemResult(app, owner, run);
    expect(
      app.queryClient.getQueryState(contestQueryKeys.catalogPreview(ref, TEST_USER.id))
        ?.isInvalidated,
    ).toBe(true);
    catalog();
    expect(await screen.findByText("1 / 1")).toBeVisible();
    expect(screen.getByRole("link", { name: /Задача A.*Полное решение/u })).toBeVisible();
    expect(loadRuns).toHaveBeenCalledTimes(2);
    expect(otherRuns).toHaveBeenCalledOnce();
  } finally {
    app.dispose();
  }
});

it("keeps contest ID order while cached account previews refresh with different deadlines", async () => {
  const first = { ref: TEST_CONTEST_REF, title: "Первый" };
  const second = { ref: { ...TEST_CONTEST_REF, contestId: "999" }, title: "Второй" };
  const now = Date.now();
  const day = 86_400_000;
  const secondRead = Promise.withResolvers<number>();
  let isRefreshing = false;
  const makeSession = ({ ref, title }: ContestSummary, days: number) =>
    createMockSession({
      ref,
      status: async () => {
        let offset = days;
        if (isRefreshing) {
          offset = days === 2 ? 10 : await secondRead.promise;
        }
        return { ref, title, endsAt: now + offset * day, problems: [], languages: [] };
      },
    });
  const firstSession = makeSession(first, 2);
  const secondSession = makeSession(second, 4);
  const provider = {
    ...createMockProvider(),
    account: {
      login: () =>
        Promise.resolve({
          user: TEST_USER,
          catalog: { load: () => Promise.resolve([second, first]) },
          enter: (id: string) =>
            Promise.resolve(id === first.ref.contestId ? firstSession : secondSession),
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

  try {
    expect(await screen.findByText(formatMoscowDeadline(now + 4 * day, "short"))).toBeVisible();
    expect(contestTitles()).toEqual([second.title, first.title]);
    isRefreshing = true;
    const refresh = app.queryClient.invalidateQueries({
      predicate: (query) => query.queryKey.includes("catalogPreview"),
    });
    try {
      expect(await screen.findByText(formatMoscowDeadline(now + 10 * day, "short"))).toBeVisible();
      expect(contestTitles()).toEqual([second.title, first.title]);
    } finally {
      secondRead.resolve(6);
      await refresh;
    }
    expect(await screen.findByText(formatMoscowDeadline(now + 6 * day, "short"))).toBeVisible();
    expect(contestTitles()).toEqual([second.title, first.title]);
  } finally {
    app.dispose();
  }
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
    shouldReadDuringRenewal = false,
  ) => {
    const secondUser = { id: "another-user", login: "other", displayName: "Другой участник" };
    const runs = vi.fn(() => Promise.resolve([]));
    // The catalog's summary read follows its rule and reaches the test's status.
    // A full read, such as the connection probe, stays the mock's.
    const countedStatus =
      (base: ContestSession, status: ContestSession["status"]): ContestSession["status"] =>
      async (request) => {
        const summary = request?.summary;
        return summary === undefined
          ? await base.status(request)
          : await summary.retry(async () => await status());
      };
    let openings = 0;
    const enter = vi.fn(async (id: string, user: UserIdentity, retry?: RetryCatalogStatus) => {
      openings += 1;
      const base = createMockSession({ ref: { ...ref, contestId: id }, user });
      const session: ContestSession = {
        ...base,
        status:
          user === TEST_USER
            ? countedStatus(base, status)
            : () => Promise.resolve(successfulStatus),
        hasDeferredDiscovery: true as const,
        runs,
      };
      if (shouldReadDuringRenewal && retry !== undefined && openings > 1) {
        const initial = await retry(async () => await status());
        return { ...session, status: () => Promise.resolve(initial) };
      }
      return session;
    });
    const login = vi.fn<AccountAccess["login"]>((_instance, input) => {
      const user = input.login === credentials.login ? TEST_USER : secondUser;
      return Promise.resolve({
        user,
        catalog: { load: () => Promise.resolve(catalog) },
        enter: (id, options) => enter(id, user, options?.retryCatalogStatus),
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
    const final = providerError({ kind: "timeout", retryable: true }, "private fixture body", {
      timeoutMs: 4000,
    });
    const status = vi
      .fn<ContestSession["status"]>()
      .mockRejectedValueOnce(timeout())
      .mockRejectedValueOnce(timeout())
      .mockRejectedValue(final);
    const { app, runs } = await fixture(status);
    await advance(60_000);
    expect(status).toHaveBeenCalledTimes(3);
    expect(runs).toHaveBeenCalledTimes(1);
    const diagnostic = screen.getByRole("alert");
    expect(diagnostic).toBeVisible();
    expect(diagnostic).toHaveTextContent("4000 ms");
    expect(diagnostic).not.toHaveTextContent("private fixture body");
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue();
    vi.stubGlobal(
      "navigator",
      Object.assign(Object.create(navigator) as Navigator, { clipboard: { writeText } }),
    );
    try {
      fireEvent.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
      await advance(0);
      expect(writeText).toHaveBeenCalledWith(diagnostic.textContent);
    } finally {
      vi.unstubAllGlobals();
    }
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
    expect(screen.getByRole("alert")).toBeVisible();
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
    expect(screen.getByRole("alert")).toBeVisible();
    expect(status).toHaveBeenCalledTimes(3);
    expect(enter).toHaveBeenCalledTimes(2);
    expect(login).toHaveBeenCalledTimes(1);
    app.dispose();
  });

  it("honors Retry-After inside renewal and reuses the successful third status", async () => {
    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    const unavailable = Object.assign(
      providerError({ kind: "protocol", retryable: true }, null, { httpStatus: 503 }),
      { httpStatus: 503, retryAfterMs: 3000 },
    );
    const status = vi
      .fn<ContestSession["status"]>()
      .mockRejectedValueOnce(expired)
      .mockRejectedValueOnce(unavailable)
      .mockResolvedValue(successfulStatus);
    const { app, enter, login } = await fixture(status, contests, true);
    await advance(2999);
    expect(status).toHaveBeenCalledTimes(2);
    await advance(10);
    expect(screen.getByRole("link", { name: /Задача A/u })).toBeVisible();
    expect(status).toHaveBeenCalledTimes(3);
    expect(enter).toHaveBeenCalledTimes(2);
    expect(login).toHaveBeenCalledOnce();
    app.dispose();
  });

  it("does not renew after the third actual status request expires", async () => {
    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    const status = vi
      .fn<ContestSession["status"]>()
      .mockRejectedValueOnce(timeout())
      .mockRejectedValueOnce(timeout())
      .mockRejectedValue(expired);
    const { app, enter, login } = await fixture(status, contests, true);
    await advance(60_000);
    expect(screen.getByRole("alert")).toHaveTextContent("Сессия истекла");
    expect(status).toHaveBeenCalledTimes(3);
    expect(enter).toHaveBeenCalledOnce();
    expect(login).toHaveBeenCalledOnce();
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

it("renders a deadline skeleton while previews load, then the deadline date or a dash", async () => {
  const firstRef = { ...TEST_CONTEST_REF, contestId: "840" };
  const secondRef = { ...TEST_CONTEST_REF, contestId: "841" };
  const fallbackEnd = Date.UTC(2027, 4, 1, 10, 0);
  const realDeadline = Date.UTC(2026, 11, 26, 7, 0);
  const release = Promise.withResolvers<boolean>();
  const firstSession = {
    ...createMockSession({
      ref: firstRef,
      status: async () => {
        await release.promise;
        return { ref: firstRef, title: "Первый", problems: [], languages: [] };
      },
    }),
    deadlines: { load: () => Promise.resolve([{ at: realDeadline, title: "Дедлайн" }]) },
  };
  const secondSession = {
    ...createMockSession({
      ref: secondRef,
      status: async () => {
        await release.promise;
        return { ref: secondRef, title: "Второй", problems: [], languages: [] };
      },
    }),
    deadlines: { load: () => Promise.resolve([]) },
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
                { ref: firstRef, title: "Первый", endsAt: fallbackEnd },
                { ref: secondRef, title: "Второй" },
              ]),
          },
          enter: (id: string) =>
            Promise.resolve(id === firstRef.contestId ? firstSession : secondSession),
          logout: () => Promise.resolve(),
        }),
    },
  };
  const app = createContestApp({ provider, instance: TEST_INSTANCE });
  await app.account?.login({ login: TEST_USER.login, password: "fixture" });
  const { container } = render(
    <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
      <ContestsView />
    </ContestAppProvider>,
  );

  try {
    expect(await screen.findByText("Первый")).toBeVisible();
    expect(container.querySelectorAll("[data-bj-deadline-skeleton]")).toHaveLength(2);
    expect(screen.queryByText(formatMoscowDeadline(fallbackEnd, "short"))).toBeNull();
    expect(screen.queryByText("—")).toBeNull();

    release.resolve(true);
    expect(await screen.findByText(formatMoscowDeadline(realDeadline, "short"))).toBeVisible();
    expect(container.querySelectorAll("[data-bj-deadline-skeleton]")).toHaveLength(0);
    expect(screen.getByText("—")).toBeVisible();
  } finally {
    release.resolve(true);
    app.dispose();
  }
});

it("clamps long contest titles to two lines on desktop and exposes the full title attribute", async () => {
  const longTitle =
    "ДЗ 1 · Основы программирования, структуры данных, алгоритмы сортировки, динамическое программирование и графы";
  const ref = { ...TEST_CONTEST_REF, contestId: "840" };
  const session = createMockSession({ ref });
  const provider = {
    ...createMockProvider(),
    account: {
      login: () =>
        Promise.resolve({
          user: TEST_USER,
          catalog: { load: () => Promise.resolve([{ ref, title: longTitle }]) },
          enter: () => Promise.resolve(session),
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

  try {
    const link = await screen.findByRole("link", { name: longTitle });
    expect(link).toHaveAttribute("title", longTitle);
    expect(link).toHaveClass("md:line-clamp-2");
  } finally {
    app.dispose();
  }
});
