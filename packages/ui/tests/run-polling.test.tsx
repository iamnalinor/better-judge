import type { JSX, ReactNode } from "react";

import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  type ProblemDetails,
  problemId,
  providerError,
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

  it("keeps the cached source failure when only the verdict is refreshed", async () => {
    const clock = createClock();
    const sourceError = providerError({ kind: "protocol", retryable: true }, null, {
      httpStatus: 503,
    });
    const run = vi
      .fn<ContestSession["run"]>()
      .mockResolvedValueOnce({ ...details({ kind: "RUN" }), sourceError })
      .mockResolvedValueOnce(details({ kind: "OK" }));
    const { app, wrapper } = mountHook(run);
    const { result, rerender, unmount } = renderHook(
      (shouldIncludeSource: boolean) =>
        useRunQuery(TEST_CONTEST_REF, rid, { includeSource: shouldIncludeSource }),
      { wrapper, initialProps: true },
    );
    await clock.settle();
    expect(result.current.data?.sourceError).toBe(sourceError);

    rerender(false);
    await clock.settle();
    rerender(true);
    await clock.settle();
    expect(run).toHaveBeenCalledTimes(2);
    expect(result.current.data?.verdict).toEqual({ kind: "OK" });
    expect(result.current.data?.sourceError).toBe(sourceError);
    unmount();
    app.dispose();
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

  it("keeps polling the same run in two independent query clients", async () => {
    const clock = createClock();
    const clients = [0, 1].map(() => {
      const run = vi.fn<ContestSession["run"]>(() => Promise.resolve(details({ kind: "RUN" })));
      const { app, wrapper } = mountHook(run);
      const view = renderHook(() => useRunQuery(TEST_CONTEST_REF, rid), { wrapper });
      return { app, run, view };
    });
    await clock.advanceTo(3750);
    for (const { app, run, view } of clients) {
      expect(run).toHaveBeenCalledTimes(3);
      view.unmount();
      app.dispose();
    }
  });

  it("hands polling over when the first observer leaves the shared client", async () => {
    const clock = createClock();
    const run = vi.fn<ContestSession["run"]>(() => Promise.resolve(details({ kind: "RUN" })));
    const { app, wrapper } = mountHook(run);
    const first = renderHook(() => useRunQuery(TEST_CONTEST_REF, rid), { wrapper });
    const second = renderHook(() => useRunQuery(TEST_CONTEST_REF, rid), { wrapper });
    await clock.advanceTo(1500);
    expect(run).toHaveBeenCalledTimes(2);
    first.unmount();
    await clock.advanceTo(3750);
    expect(run).toHaveBeenCalledTimes(3);
    second.unmount();
    await clock.advance(10_000);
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

const mountScreen = (
  session: ContestSession,
  screenElement: JSX.Element,
  entry = "/ejudge/contests/2401/problem/1?tab=runs",
) => {
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  app.setSession(session);
  const view = render(
    <ContestAppProvider app={app} router={adapter}>
      <MemoryRouter initialEntries={[entry]}>{screenElement}</MemoryRouter>
    </ContestAppProvider>,
  );
  return { ...view, app };
};

/** A contest where the opened submission and a newer one are both still being judged. */
const twoJudgingRuns = (isListed: boolean) => {
  const answers = new Map<string, number>();
  const verdictOf = (id: string): Verdict =>
    (answers.get(id) ?? 0) >= 2 ? { kind: "OK" } : { kind: "RUN" };
  const run = vi.fn<ContestSession["run"]>((id) => {
    answers.set(id, (answers.get(id) ?? 0) + 1);
    return Promise.resolve({
      ...details(verdictOf(id)),
      id,
      submittedAt: Number(id) * 1000,
    });
  });
  const runs = vi.fn<ContestSession["runs"]>(() =>
    Promise.resolve(
      (isListed ? ["1", "2"] : ["2"]).map((id) => ({
        ...summary(verdictOf(id)),
        id: runId(id),
        submittedAt: Number(id) * 1000,
      })),
    ),
  );
  const askedFor = (id: string): number =>
    run.mock.calls.filter(([requested]) => requested === id).length;
  return { askedFor, run, session: contestSession({ runs, run }) };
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
    const submissions = screen.getByRole("tabpanel", { name: /^Посылки/u });
    expect(within(submissions).getByRole("button", { name: /Полное решение/u })).toBeVisible();
    app.dispose();
  });

  it.each([true, false])(
    "polls only the open run until final, then the next active run (open run listed: %s)",
    async (isListed) => {
      const clock = createClock();
      const { askedFor, run, session } = twoJudgingRuns(isListed);
      const { app } = mountScreen(
        session,
        <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} problemId="1" />,
        "/ejudge/contests/2401/problem/1?tab=runs&run=1",
      );

      await clock.settle();
      expect(screen.getByRole("link", { name: "Страница посылки" })).toHaveAttribute(
        "href",
        "/ejudge/contests/2401/runs/1",
      );
      // The newer run being judged is not polled behind the opened one.
      expect(askedFor("1")).toBe(1);
      expect(askedFor("2")).toBe(0);

      await clock.advanceTo(1490);
      expect(run).toHaveBeenCalledTimes(1);
      await clock.advanceTo(1515);
      // The opened run got its final verdict, and only then the newer one takes over.
      expect(askedFor("1")).toBe(2);
      expect(askedFor("2")).toBe(1);
      expect(screen.queryByText("Тестируется")).toBeNull();

      await clock.advanceTo(3025);
      expect(askedFor("2")).toBe(2);
      // The problem badge follows the last verdict without the user leaving the opened run.
      expect(screen.getByRole("button", { name: /Полное решение/u })).toBeVisible();

      // Both verdicts are final: nothing is asked again.
      await clock.advance(60_000);
      expect(askedFor("1")).toBe(2);
      expect(askedFor("2")).toBe(2);
      app.dispose();
    },
  );

  it("polls the listed run after the unlisted open run fails without details", async () => {
    const clock = createClock();
    const { askedFor, run, session } = twoJudgingRuns(false);
    const opened = Promise.withResolvers<RunDetails>();
    run.mockReturnValueOnce(opened.promise);
    const { app } = mountScreen(
      session,
      <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} problemId="1" />,
      "/ejudge/contests/2401/problem/1?tab=runs&run=1",
    );

    await clock.advance(3000);
    expect(askedFor("1")).toBe(1);
    expect(askedFor("2")).toBe(0);

    opened.reject(providerError({ kind: "notFound", retryable: false }, null));
    await clock.settle();
    expect(askedFor("2")).toBe(1);

    await clock.advance(1600);
    expect(askedFor("1")).toBe(1);
    expect(askedFor("2")).toBe(2);
    app.dispose();
  });

  it("asks for an opened run with a final verdict once while the newer one keeps being polled", async () => {
    const clock = createClock();
    const newerId = runId("2");
    const run = vi.fn<ContestSession["run"]>((id) =>
      Promise.resolve(
        id === rid
          ? details({ kind: "WA" })
          : { ...details({ kind: "RUN" }), id: newerId, submittedAt: 2000 },
      ),
    );
    const runs = vi.fn<ContestSession["runs"]>(() =>
      Promise.resolve([
        { ...summary({ kind: "RUN" }), id: newerId, submittedAt: 2000 },
        summary({ kind: "WA" }),
      ]),
    );
    const { app } = mountScreen(
      contestSession({ runs, run }),
      <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} problemId="1" />,
      "/ejudge/contests/2401/problem/1?tab=runs&run=1",
    );

    await clock.settle();
    await clock.advance(8000);
    expect(run.mock.calls.filter(([id]) => id === rid)).toHaveLength(1);
    expect(run.mock.calls.filter(([id]) => id === newerId).length).toBeGreaterThanOrEqual(3);
    app.dispose();
  });
});

describe("credited workspace results", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([true, false])(
    "preserves an earlier ACM solution alongside the latest WA (wide: %s)",
    async (wide) => {
      vi.stubGlobal("matchMedia", () => ({
        matches: wide,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }));
      const clock = createClock();
      const wrong = { ...summary({ kind: "WA" }), score: 0 };
      const base = contestSession({ runs: () => Promise.resolve([wrong]), run: vi.fn() });
      const load = vi.fn(() => Promise.resolve({ ...problem, solved: true, bestScore: 0 }));
      const session: ContestSession = {
        ...base,
        problem: load,
        status: async () => ({
          ...(await base.status()),
          scoreSystem: "binary",
          problems: [problem, { id: problemId("2"), shortName: "B", title: "Other", solved: true }],
        }),
      };
      const { app } = mountScreen(session, <ProblemWorkspace />);
      await clock.settle();
      const activeLabel = wide ? /^A.*OK$/u : /^A\..*Полное решение/u;
      const otherLabel = wide ? /^B.*OK$/u : /^B\..*Полное решение/u;
      expect(screen.getByRole("button", { name: activeLabel })).toBeVisible();
      expect(screen.getByRole("button", { name: otherLabel })).toBeVisible();
      expect(screen.queryByRole("button", { name: "OK" }) !== null).toBe(!wide);
      const submissions = screen.getByRole("tabpanel", { name: /^Посылки/u });
      expect(
        within(submissions).getByRole("button", { name: /Неправильный ответ/u }),
      ).toBeVisible();
      expect(load).toHaveBeenCalledOnce();
      app.dispose();
    },
  );

  it.each([true, false])(
    "refreshes only the judged Kirov problem once even when the receipt is not listed (listed: %s)",
    async (listed) => {
      const clock = createClock();
      const pending = summary({ kind: "RUN" });
      const old = { ...summary({ kind: "PT" }), id: runId("0"), submittedAt: 500, score: 0 };
      const run = vi
        .fn<ContestSession["run"]>()
        .mockResolvedValueOnce(details({ kind: "RUN" }))
        .mockResolvedValue({ ...details({ kind: "PT" }), score: 55 });
      const base = contestSession({
        runs: () => Promise.resolve(listed ? [old, pending] : [old]),
        run,
      });
      const status = vi.fn<ContestSession["status"]>(async () => ({
        ...(await base.status()),
        scoreSystem: "points",
      }));
      const load = vi
        .fn<ContestSession["problem"]>()
        .mockResolvedValueOnce({ ...problem, bestScore: 0, bestRun: old.id, fullScore: 75 })
        .mockResolvedValue({ ...problem, bestScore: 42, bestRun: rid, fullScore: 75 });
      const { app } = mountScreen(
        { ...base, status, problem: load },
        <ProblemWorkspace />,
        "/ejudge/contests/2401/problem/1?tab=runs&run=1",
      );
      await clock.settle();
      expect(screen.getByRole("button", { name: "0/75" })).toBeVisible();
      expect(load).toHaveBeenCalledOnce();
      await clock.advanceTo(1520);
      await clock.settle();
      expect(screen.getByRole("button", { name: "42/75" })).toBeVisible();
      expect(screen.getByRole("button", { name: /A\..*42\/75/u })).toBeVisible();
      await clock.advance(60_000);
      expect(run).toHaveBeenCalledTimes(2);
      expect(load).toHaveBeenCalledTimes(2);
      expect(status).toHaveBeenCalledOnce();
      app.dispose();
    },
  );
});
