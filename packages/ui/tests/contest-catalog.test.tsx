import { render, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { type ContestSummary, problemId, runId } from "@better-judge/contract";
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
