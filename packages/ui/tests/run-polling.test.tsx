import type { JSX, ReactNode } from "react";

import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  type ProblemDetails,
  problemId,
  type RunDetails,
  runId,
  type RunSummary,
  type Verdict,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { reactRouterAdapter } from "@better-judge/ui/react-router";
import { ProblemWorkspace, RunsView } from "@better-judge/ui/screens";

import { useRunQuery } from "../src/screens/parts/session-queries.ts";
import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

const pid = problemId("1");
const rid = runId("1");

const details = (verdict: Verdict): RunDetails => ({
  id: rid,
  problemId: pid,
  submittedAt: 1000,
  verdict,
  protocolDepth: "verdict",
});

const summary = (verdict: Verdict): RunSummary => ({
  id: rid,
  problemId: pid,
  submittedAt: 1000,
  verdict,
});

const SETTLE_STEPS_MS = 8;

const advance = async (ms: number): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

/**
Drives the fake clock of one test. A zero-delay timer scheduled while the clock is already
ticking is queued one millisecond ahead, so waiting for requests means advancing the clock.
*/
const createClock = () => {
  const startAt = Date.now();
  const elapsed = (): number => Date.now() - startAt;
  const advanceTo = async (targetMs: number): Promise<void> => {
    const remaining = targetMs - elapsed();
    if (remaining > 0) {
      await advance(remaining);
    }
  };
  return {
    advance,
    advanceTo,
    elapsed,
    /** Lets the first requests resolve and the screens show their answers. */
    settle: async (): Promise<void> => {
      await advanceTo(elapsed() + SETTLE_STEPS_MS);
    },
  };
};

const setDocumentHidden = (isHidden: boolean): void => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => isHidden });
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
};

const mountHook = (run: ContestSession["run"]) => {
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  app.setSession({ ...createMockSession(), run });
  function TestWrapper({ children }: { readonly children: ReactNode }): JSX.Element {
    return (
      <ContestAppProvider app={app} router={createMockRouter()}>
        {children}
      </ContestAppProvider>
    );
  }
  return { app, wrapper: TestWrapper };
};

describe("run polling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("backs off from 1.5 to 3 seconds while judging and stops at the final verdict", async () => {
    const clock = createClock();
    const verdicts: readonly Verdict[] = [
      { kind: "Q" },
      { kind: "RUN" },
      { kind: "RUN" },
      { kind: "OK" },
    ];
    let answers = 0;
    const run = vi.fn<ContestSession["run"]>(() => {
      const verdict = verdicts[answers] ?? { kind: "OK" };
      answers += 1;
      return Promise.resolve(details(verdict));
    });
    const { app, wrapper } = mountHook(run);
    const { unmount } = renderHook(() => useRunQuery(TEST_CONTEST_REF, rid), { wrapper });

    expect(run).toHaveBeenCalledTimes(1);
    await clock.advanceTo(1499);
    expect(run).toHaveBeenCalledTimes(1);
    await clock.advanceTo(1500);
    expect(run).toHaveBeenCalledTimes(2);
    await clock.advanceTo(3749);
    expect(run).toHaveBeenCalledTimes(2);
    await clock.advanceTo(3750);
    expect(run).toHaveBeenCalledTimes(3);
    await clock.advanceTo(6749);
    expect(run).toHaveBeenCalledTimes(3);
    await clock.advanceTo(6750);
    expect(run).toHaveBeenCalledTimes(4);

    // The last answer was final: nothing is requested afterwards.
    await clock.advance(120_000);
    expect(run).toHaveBeenCalledTimes(4);
    unmount();
    app.dispose();
  });

  it.each([{ kind: "PENDING" }, { kind: "PR" }] as const)(
    "polls the $kind verdict every 20 seconds",
    async (verdict) => {
      const clock = createClock();
      const run = vi.fn<ContestSession["run"]>(() => Promise.resolve(details(verdict)));
      const { app, wrapper } = mountHook(run);
      const { unmount } = renderHook(() => useRunQuery(TEST_CONTEST_REF, rid), { wrapper });

      await clock.advanceTo(19_999);
      expect(run).toHaveBeenCalledTimes(1);
      await clock.advanceTo(20_001);
      expect(run).toHaveBeenCalledTimes(2);
      await clock.advance(40_000);
      expect(run).toHaveBeenCalledTimes(4);
      unmount();
      app.dispose();
    },
  );

  it("pauses in a hidden tab, resumes when it is visible, and stops on unmount", async () => {
    const clock = createClock();
    const run = vi.fn<ContestSession["run"]>(() => Promise.resolve(details({ kind: "RUN" })));
    const { app, wrapper } = mountHook(run);
    const { unmount } = renderHook(() => useRunQuery(TEST_CONTEST_REF, rid), { wrapper });

    await clock.advanceTo(1500);
    expect(run).toHaveBeenCalledTimes(2);

    setDocumentHidden(true);
    await clock.advance(60_000);
    expect(run).toHaveBeenCalledTimes(2);

    // The interval restarts from the moment the tab is visible again, with the next backoff step.
    setDocumentHidden(false);
    const visibleAgainAt = clock.elapsed();
    await clock.advanceTo(visibleAgainAt + 2249);
    expect(run).toHaveBeenCalledTimes(2);
    await clock.advanceTo(visibleAgainAt + 2251);
    expect(run).toHaveBeenCalledTimes(3);

    unmount();
    await clock.advance(60_000);
    expect(run).toHaveBeenCalledTimes(3);
    app.dispose();
  });

  it("sends one request per interval when two views observe the same run", async () => {
    const clock = createClock();
    const run = vi.fn<ContestSession["run"]>(() => Promise.resolve(details({ kind: "RUN" })));
    const { app, wrapper } = mountHook(run);
    const view = renderHook(
      () => {
        useRunQuery(TEST_CONTEST_REF, rid);
        useRunQuery(TEST_CONTEST_REF, rid);
      },
      { wrapper },
    );

    expect(run).toHaveBeenCalledTimes(1);
    await clock.advanceTo(3750);
    expect(run).toHaveBeenCalledTimes(3);
    view.unmount();
    app.dispose();
  });
});

const problem: ProblemDetails = {
  id: pid,
  shortName: "A",
  title: "A+B",
  viewable: true,
  submittable: true,
  limits: {},
  languages: [],
};

const contestSession = (overrides: {
  readonly runs: ContestSession["runs"];
  readonly run: ContestSession["run"];
}): ContestSession => ({
  ...createMockSession(),
  status: () =>
    Promise.resolve({
      ref: TEST_CONTEST_REF,
      title: "Контест",
      phase: "running",
      problems: [{ id: pid, shortName: "A", title: "A+B", viewable: true, submittable: true }],
      languages: [],
    }),
  problem: () => Promise.resolve(problem),
  statement: () => Promise.resolve({ format: "text", body: "a + b" }),
  ...overrides,
});

/** A contest where one submission keeps being judged until the second answer of the run. */
const judgingContest = () => {
  let answers = 0;
  const run = vi.fn<ContestSession["run"]>(() => {
    answers += 1;
    return Promise.resolve(details(answers >= 2 ? { kind: "OK" } : { kind: "RUN" }));
  });
  const runs = vi.fn<ContestSession["runs"]>(() =>
    Promise.resolve([summary(answers >= 2 ? { kind: "OK" } : { kind: "RUN" })]),
  );
  return { run, session: contestSession({ runs, run }) };
};

const adapter = reactRouterAdapter("/ejudge");

const mountScreen = (session: ContestSession, screenElement: JSX.Element) => {
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  app.setSession(session);
  const view = render(
    <ContestAppProvider app={app} router={adapter}>
      <MemoryRouter initialEntries={["/ejudge/2401/1?tab=runs"]}>{screenElement}</MemoryRouter>
    </ContestAppProvider>,
  );
  return { ...view, app };
};

describe("run polling on screens", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps judging visible in the runs table until the final verdict arrives", async () => {
    const clock = createClock();
    const { run, session } = judgingContest();
    const { app } = mountScreen(session, <RunsView contestId={TEST_CONTEST_REF.contestId} />);

    await clock.settle();
    expect(screen.getByText("Тестируется")).toBeVisible();
    expect(run).toHaveBeenCalledTimes(1);

    // The first repeat is asked for 1.5 seconds after the screen learned about the run.
    await clock.advanceTo(1490);
    expect(run).toHaveBeenCalledTimes(1);
    await clock.advanceTo(1515);
    expect(run).toHaveBeenCalledTimes(2);

    expect(screen.queryByText("Тестируется")).toBeNull();
    expect(screen.getAllByText("OK").length).toBeGreaterThan(0);

    // The verdict is final: the table does not ask again.
    await clock.advance(60_000);
    expect(run).toHaveBeenCalledTimes(2);
    app.dispose();
  });

  it("keeps polling the judged run while the statement tab is open", async () => {
    const clock = createClock();
    const { run, session } = judgingContest();
    const { app } = mountScreen(
      session,
      <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} problemId="1" />,
    );

    await clock.settle();
    expect(screen.getByRole("button", { name: /проверяется/u })).toBeVisible();
    expect(screen.getByText("Тестируется")).toBeVisible();
    expect(run).toHaveBeenCalledTimes(1);

    // The user reads the statement while the run is being judged: the list is not on screen.
    fireEvent.click(screen.getByRole("tab", { name: "Описание" }));
    await clock.settle();
    expect(screen.getByText("a + b")).toBeVisible();
    expect(screen.queryByText("Тестируется")).toBeNull();

    await clock.advanceTo(1490);
    expect(run).toHaveBeenCalledTimes(1);
    await clock.advanceTo(1515);
    expect(run).toHaveBeenCalledTimes(2);

    // The problem badge follows the final verdict without the user returning to the list.
    expect(screen.queryByRole("button", { name: /проверяется/u })).toBeNull();
    expect(screen.getByRole("button", { name: /Полное решение/u })).toBeVisible();

    // Back on the submissions tab the list already shows the final verdict.
    fireEvent.click(screen.getByRole("tab", { name: /^Посылки/u }));
    await clock.settle();
    expect(screen.queryByText("Тестируется")).toBeNull();
    expect(screen.getByRole("button", { name: /OK/u })).toBeVisible();
    app.dispose();
  });
});
