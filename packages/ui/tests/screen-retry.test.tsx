import type { ReactNode } from "react";

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  type ContestStatus,
  type ContestSummary,
  problemId,
  providerError,
  type RunDetails,
  runId,
  type Standings,
} from "@better-judge/contract";
import { type ContestApp, ContestAppProvider, createContestApp } from "@better-judge/ui";
import {
  ContestsView,
  ProblemWorkspace,
  RunDetailView,
  RunsView,
  StandingsView,
} from "@better-judge/ui/screens";

import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
  TEST_USER,
} from "./support/mock-provider.ts";

const failure = () => providerError({ kind: "forbidden", retryable: false }, null);

/** First call rejects, later calls wait for the gate. */
const failThenWait = <T,>(gate: PromiseWithResolvers<T>) =>
  vi
    .fn<() => Promise<T>>()
    .mockRejectedValueOnce(failure())
    .mockImplementation(async () => await gate.promise);

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup();
  }
});

const mount = (app: ContestApp, ui: ReactNode, release: () => void): void => {
  const view = render(
    <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
      {ui}
    </ContestAppProvider>,
  );
  cleanups.push(() => {
    release();
    view.unmount();
    app.dispose();
  });
};

/** The panel stays with a busy, disabled button and no skeleton while the repeated read runs. */
const retryKeepsPanel = async (skeleton: string): Promise<void> => {
  const alert = await screen.findByRole("alert");
  await userEvent.click(within(alert).getByRole("button", { name: "Повторить" }));
  expect(await screen.findByRole("button", { name: "Повторить", busy: true })).toBeDisabled();
  expect(screen.getByRole("alert")).toBeVisible();
  expect(screen.queryByRole("status", { name: skeleton })).toBeNull();
};

const withSession = (session: ContestSession): ContestApp => {
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  app.setSession(session);
  return app;
};

describe("retry of a failed first read", () => {
  it("keeps the catalog error panel until the repeated read settles", async () => {
    const gate = Promise.withResolvers<readonly ContestSummary[]>();
    const load = failThenWait(gate);
    const provider = createMockProvider({ catalog: () => Promise.resolve({ load }) });
    const app = createContestApp({ provider, instance: TEST_INSTANCE });
    mount(app, <ContestsView />, () => {
      gate.resolve([]);
    });

    await retryKeepsPanel("Загрузка контестов");
    gate.resolve([]);
    expect(await screen.findByText("Пока нет :(")).toBeVisible();
  });

  it("keeps the run error panel until the repeated read settles", async () => {
    const gate = Promise.withResolvers<RunDetails>();
    const run = failThenWait(gate);
    const app = withSession({ ...createMockSession(), run });
    mount(app, <RunDetailView contestId={TEST_CONTEST_REF.contestId} runId="1" />, () => {
      gate.reject(failure());
    });

    await retryKeepsPanel("Загрузка посылки");
    gate.resolve({
      id: runId("1"),
      problemId: problemId("1"),
      submittedAt: Date.now(),
      verdict: { kind: "OK" },
      protocolDepth: "tests",
      tests: [],
    });
    expect(await screen.findByRole("heading", { name: /Посылка 1/ })).toBeVisible();
  });

  it("keeps the workspace error panel until the repeated status read settles", async () => {
    const gate = Promise.withResolvers<ContestStatus>();
    const status = failThenWait(gate);
    const app = withSession(createMockSession({ status }));
    mount(app, <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} problemId="1" />, () => {
      gate.reject(failure());
    });

    await retryKeepsPanel("Загрузка задач");
    expect(screen.queryByRole("status", { name: "Загрузка условия" })).toBeNull();
    gate.resolve({
      ref: TEST_CONTEST_REF,
      title: "Тестовый контест",
      phase: "running",
      problems: [{ id: problemId("1"), shortName: "A", title: "A+B" }],
      languages: [],
    });
    expect(await screen.findByRole("heading", { name: /A\+B/ })).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the standings error panel until the repeated table read settles", async () => {
    const gate = Promise.withResolvers<Standings>();
    const load = failThenWait(gate);
    const app = withSession({ ...createMockSession(), standings: { load } });
    mount(app, <StandingsView contestId={TEST_CONTEST_REF.contestId} />, () => {
      gate.reject(failure());
    });

    await retryKeepsPanel("Загрузка результатов");
    gate.resolve({ frozen: false, virtual: false, problems: [], rows: [] });
    expect(await screen.findByText("Результатов пока нет")).toBeVisible();
  });

  it("keeps the contest entry error panel while the account enters the contest again", async () => {
    const gate = Promise.withResolvers<ContestSession>();
    const enter = failThenWait(gate);
    const provider = {
      ...createMockProvider(),
      account: {
        login: () =>
          Promise.resolve({
            user: TEST_USER,
            catalog: { load: () => Promise.resolve([]) },
            enter,
            logout: () => Promise.resolve(),
          }),
      },
    };
    const app = createContestApp({ provider, instance: TEST_INSTANCE });
    await app.account?.login({ login: TEST_USER.login, password: "fixture" });
    mount(app, <RunsView contestId={TEST_CONTEST_REF.contestId} />, () => {
      gate.reject(failure());
    });

    await retryKeepsPanel("Загрузка посылок");
    expect(enter).toHaveBeenCalledTimes(2);
    gate.resolve(createMockSession());
    expect(await screen.findByText("Посылок пока нет")).toBeVisible();
  });
});
