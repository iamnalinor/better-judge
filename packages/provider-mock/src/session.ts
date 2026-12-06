import {
  type ContestRef,
  type ContestSession,
  type ContestStatus,
  type Language,
  type ProblemDetails,
  problemId,
  type ProblemId,
  type SubmitInput,
  type UserIdentity,
} from "@better-judge/contract";

import type { MockProblem } from "./contest-problems.ts";
import type { RunHistory } from "./runs.ts";
import type { Tweaks, TweaksStore } from "./tweaks.ts";

import { checkAbort, type MockClock, wait } from "./clock.ts";
import { failure } from "./failure.ts";
import { type SessionFeatures, synchronizeFeatures } from "./session-features.ts";
import { isAccepted } from "./standings.ts";
import { statementFor } from "./statement.ts";
import { type MockContest, summarizeProblem } from "./world.ts";

export type SessionContext = {
  readonly ref: ContestRef;
  readonly user: UserIdentity;
  readonly contest: MockContest;
  readonly clock: MockClock;
  readonly origin: number;
  readonly tweaks: TweaksStore;
  readonly languages: readonly Language[];
  readonly observeTweaks: (settings: Tweaks) => void;
  readonly endsAt: (tweaks: Tweaks) => number;
  readonly history: () => RunHistory;
};

const byId = (contest: MockContest, id: ProblemId): MockProblem => {
  const problem = contest.problems.find(({ no }) => String(no) === id);
  if (problem === undefined) {
    throw failure("notFound", "PROBLEM_NOT_FOUND");
  }
  return problem;
};

const validateSubmission = (
  context: SessionContext,
  input: SubmitInput,
  tweaks: Tweaks,
): MockProblem => {
  const problem = byId(context.contest, input.problemId);
  if (context.clock.now() >= context.endsAt(tweaks)) {
    throw failure("contestNotRunning", "SUBMISSION_DEADLINE_PASSED");
  }
  if (context.languages.every(({ id }) => id !== input.languageId)) {
    throw failure("notFound", "LANGUAGE_NOT_FOUND");
  }
  return problem;
};

const describeProblem = (
  context: SessionContext,
  id: ProblemId,
  tweaks: Tweaks,
): ProblemDetails => {
  const problem = byId(context.contest, id);
  const runs = context.history().list(id, tweaks.scoring);
  const graded = runs.filter(({ verdict }) => verdict.kind !== "Q" && verdict.kind !== "RUN");
  let best: (typeof graded)[number] | undefined;
  for (const run of graded) {
    if (
      (run.score ?? Number(isAccepted(run.verdict))) >=
      (best?.score ?? Number(isAccepted(best?.verdict)))
    ) {
      best = run;
    }
  }
  return {
    ...summarizeProblem(problem.no, problem.title, tweaks.numbering),
    limits: { timeMs: 1000, memoryBytes: 64 * 1024 * 1024 },
    languages: context.languages.map((language) => language.id),
    samples: problem.samples,
    viewable: true,
    submittable: context.clock.now() < context.endsAt(tweaks),
    solved: graded.some(({ verdict }) => isAccepted(verdict)),
    attempts: runs.length,
    ...(best !== undefined && { bestRun: best.id }),
    ...(best?.score !== undefined && { bestScore: best.score }),
  };
};

const status = (context: SessionContext, settings: Tweaks): ContestStatus => {
  const { clock, contest, endsAt, languages, ref } = context;
  const serverTime = clock.now();
  const until = endsAt(settings);
  return {
    ref,
    title: contest.title,
    endsAt: until,
    serverTime,
    clockOffsetMs: 0,
    phase: serverTime < until ? "running" : "finished",
    problems: contest.problems.map(({ no, title }) =>
      summarizeProblem(no, title, settings.numbering),
    ),
    languages,
  };
};

const createAccess = ({ clock, tweaks }: SessionContext) => {
  let isClosed = false;
  return {
    call: async <T>(
      signal: AbortSignal | undefined,
      action: (settings: Tweaks) => T,
    ): Promise<T> => {
      await wait(clock, tweaks.get().latencyMs, signal);
      checkAbort(signal);
      if (isClosed) {
        throw failure("sessionExpired", "SESSION_CLOSED");
      }
      const settings = tweaks.get();
      if (settings.offline) {
        throw failure("offline", "NETWORK_UNAVAILABLE");
      }
      if (settings.sessionExpired) {
        tweaks.update({ sessionExpired: false });
        throw failure("sessionExpired", "SESSION_EXPIRED");
      }
      return action(settings);
    },
    close: (): void => {
      isClosed = true;
    },
  };
};

const sessionMethods = (
  context: SessionContext,
  { call }: ReturnType<typeof createAccess>,
): Omit<ContestSession, "logout"> => {
  const { clock, contest, history, ref, tweaks, user } = context;
  return {
    ref,
    user,
    get protocolDepth() {
      return tweaks.get().protocolDepth;
    },
    status: async (signal) => await call(signal, (settings) => status(context, settings)),
    problem: async (id, signal) =>
      await call(signal, (settings) => describeProblem(context, id, settings)),
    statement: async (id, signal) => await call(signal, () => statementFor(byId(contest, id))),
    attachment: async (id, _file, signal) =>
      await call(signal, () => {
        byId(contest, id);
        throw failure("notFound", "ATTACHMENT_NOT_FOUND");
      }),
    runs: async (filter, signal) =>
      await call(signal, (settings) => history().list(filter.problemId, settings.scoring)),
    run: async (id, signal) => await call(signal, (settings) => history().read(id, settings)),
    submit: async (input, signal) =>
      await call(signal, (settings) => {
        const problem = validateSubmission(context, input, settings);
        const runId = history().submit(input, {
          problem,
          at: clock.now(),
          script: settings.verdictScript,
        });
        if (settings.submitOutcomeUnknown) {
          throw failure("submitOutcomeUnknown", "SUBMISSION_ACKNOWLEDGEMENT_LOST");
        }
        return { runId };
      }),
  };
};

export const createSession = (context: SessionContext): ContestSession => {
  const { contest, endsAt, history, tweaks, user } = context;
  const access = createAccess(context);
  const session: ContestSession & SessionFeatures = Object.assign(sessionMethods(context, access), {
    logout: async (signal?: AbortSignal): Promise<void> => {
      await wait(context.clock, 0, signal);
      checkAbort(signal);
      access.close();
      unsubscribe();
    },
  });
  const syncFeatures = synchronizeFeatures(
    session,
    {
      contest,
      displayName: user.displayName,
      endsAt,
      history,
      origin: context.origin,
      validateSubmission: (input, settings) => validateSubmission(context, input, settings),
      variant: contest.problems.map(({ no }) => problemId(String(no))),
    },
    access.call,
  );
  syncFeatures(tweaks.get());
  const unsubscribe = tweaks.subscribe(() => {
    const settings = tweaks.get();
    context.observeTweaks(settings);
    syncFeatures(settings);
  }, "session");
  return session;
};
