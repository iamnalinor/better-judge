import type {
  ContestProvider,
  ContestSession,
  ContestSummary,
  DeadlineNote,
  InstanceRef,
  ProblemDetails,
  ProblemId,
  RunDetails,
  RunSummary,
  SiteAdapter,
  StandingCell,
  StandingRow,
  Standings,
  Verdict,
} from "@better-judge/contract";

import type { DevDeadlineMode, DevTweaks, DevTweaksStore } from "./dev-tweaks.ts";

const SEEDED_CONTEST_IDS = ["1", "2", "3"] as const;
const ONE_HOUR_MS = 3_600_000;
const ONE_DAY_MS = 24 * ONE_HOUR_MS;

const buildDeadlines = (mode: DevDeadlineMode, nowMs: number): readonly DeadlineNote[] => {
  switch (mode) {
    case "off": {
      return [];
    }
    case "open": {
      return [
        {
          at: nowMs + 5 * ONE_DAY_MS,
          title: "Дедлайн",
          note: "после — посылки не принимаются",
          blocksSubmission: true,
        },
      ];
    }
    case "day": {
      return [
        {
          at: nowMs + 14 * ONE_HOUR_MS,
          title: "Мягкий дедлайн",
          note: "−20% за сутки",
        },
        {
          at: nowMs + 3 * ONE_DAY_MS,
          title: "Жёсткий дедлайн",
          note: "после — посылки не принимаются",
          blocksSubmission: true,
        },
      ];
    }
    case "hour": {
      return [
        {
          at: nowMs + 35 * 60_000,
          title: "Дедлайн",
          note: "после — посылки не принимаются",
          blocksSubmission: true,
        },
      ];
    }
    case "closed": {
      return [
        {
          at: nowMs - 2 * ONE_HOUR_MS,
          title: "Дедлайн",
          note: "после — посылки не принимаются",
          blocksSubmission: true,
        },
      ];
    }
  }
};

const overrideVerdict = (verdict: Verdict, tweaks: DevTweaks): Verdict =>
  tweaks.verdictOverride === "server" ? verdict : { kind: tweaks.verdictOverride };

const shapeRunSummary = (run: RunSummary, tweaks: DevTweaks): RunSummary => ({
  ...run,
  verdict: overrideVerdict(run.verdict, tweaks),
});

const shapeRunDetails = (details: RunDetails, tweaks: DevTweaks): RunDetails => {
  const depth =
    tweaks.protocolDepthOverride === "server"
      ? details.protocolDepth
      : tweaks.protocolDepthOverride;
  const verdict = overrideVerdict(details.verdict, tweaks);
  if (depth === "verdict") {
    return {
      id: details.id,
      problemId: details.problemId,
      submittedAt: details.submittedAt,
      verdict,
      protocolDepth: "verdict",
      ...(details.languageId !== undefined && { languageId: details.languageId }),
      ...(details.score !== undefined && { score: details.score }),
      ...(details.source !== undefined && { source: details.source }),
      ...(details.compilerLog !== undefined && { compilerLog: details.compilerLog }),
    };
  }
  const tests =
    details.protocolDepth === "verdict"
      ? []
      : details.tests.map((test) =>
          depth === "tests"
            ? {
                number: test.number,
                verdict: test.verdict,
                ...(test.timeMs !== undefined && { timeMs: test.timeMs }),
                ...(test.memoryBytes !== undefined && { memoryBytes: test.memoryBytes }),
                ...(test.comment !== undefined && { comment: test.comment }),
              }
            : test,
        );
  return {
    ...details,
    verdict,
    protocolDepth: depth,
    tests,
  };
};

const buildLiveStandings = async (
  session: ContestSession,
  signal?: AbortSignal,
): Promise<Standings> => {
  const [status, runs] = await Promise.all([session.status(signal), session.runs({}, signal)]);
  const cells = new Map<ProblemId, { solved: boolean; attempts: number }>();
  for (const run of runs) {
    const prev = cells.get(run.problemId) ?? { solved: false, attempts: 0 };
    const isOk = run.verdict.kind === "OK";
    cells.set(run.problemId, {
      solved: prev.solved || isOk,
      attempts: prev.attempts + (isOk || prev.solved ? 0 : 1),
    });
  }
  const solvedCount = [...cells.values()].filter((c) => c.solved).length;
  const row: StandingRow = {
    place: "1",
    displayName:
      session.user.displayName.length > 0 ? session.user.displayName : session.user.login,
    solved: solvedCount,
    penalty: runs.length * 20,
    isCurrentUser: true,
    cells: status.problems.map((problem): StandingCell => {
      const state = cells.get(problem.id);
      if (state === undefined) {
        return { problemId: problem.id };
      }
      if (state.solved) {
        return { problemId: problem.id, verdict: { kind: "OK" } };
      }
      return state.attempts > 0
        ? { problemId: problem.id, verdict: { kind: "WA" } }
        : { problemId: problem.id };
    }),
  };
  return {
    problems: status.problems,
    rows: [row],
    frozen: status.phase === "frozen",
    virtual: false,
  };
};

const decorateProblem = async (
  raw: ContestSession,
  store: DevTweaksStore,
  target: { readonly id: ProblemId; readonly signal: AbortSignal | undefined },
): Promise<ProblemDetails> => {
  const details = await raw.problem(target.id, target.signal);
  return store.getSnapshot().features.deadlines === "closed"
    ? { ...details, submittable: false }
    : details;
};

export type DecoratedSessionRegistry = {
  readonly decorate: (raw: ContestSession) => ContestSession;
  readonly activeRawSessions: () => readonly ContestSession[];
};

const buildStandingsOption = (raw: ContestSession, isEnabled: boolean): Partial<ContestSession> => {
  if (!isEnabled) {
    return {};
  }
  return {
    standings: raw.standings ?? {
      load: async (signal) => await buildLiveStandings(raw, signal),
    },
  };
};

const buildVariantOption = (raw: ContestSession, isEnabled: boolean): Partial<ContestSession> => {
  if (!isEnabled) {
    return {};
  }
  return {
    variant: raw.variant ?? {
      load: async (signal) => {
        const status = await raw.status(signal);
        return status.problems.slice(0, 2).map((p) => p.id);
      },
    },
  };
};

const buildOptionalSessionFields = (
  raw: ContestSession,
  store: DevTweaksStore,
  depth: ContestSession["protocolDepth"],
): Partial<ContestSession> => {
  const tweaks = store.getSnapshot();
  return {
    ...(raw.runTest !== undefined && depth === "testData" && { runTest: raw.runTest }),
    ...(raw.customRun !== undefined && { customRun: raw.customRun }),
    ...(raw.clars !== undefined && { clars: raw.clars }),
    ...(raw.compilerOptions !== undefined && { compilerOptions: raw.compilerOptions }),
    ...buildStandingsOption(raw, tweaks.features.standings),
    ...(tweaks.features.deadlines !== "off" && {
      deadlines: {
        load: () =>
          Promise.resolve(buildDeadlines(store.getSnapshot().features.deadlines, Date.now())),
      },
    }),
    ...buildVariantOption(raw, tweaks.features.variant),
  };
};

const decorateSessionFields = (raw: ContestSession, store: DevTweaksStore): ContestSession => {
  const tweaks = store.getSnapshot();
  const depth =
    tweaks.protocolDepthOverride === "server" ? raw.protocolDepth : tweaks.protocolDepthOverride;

  return {
    ref: raw.ref,
    user: raw.user,
    protocolDepth: depth,
    status: async (signal) => await raw.status(signal),
    problem: async (id, signal) => await decorateProblem(raw, store, { id, signal }),
    statement: async (id, signal) => await raw.statement(id, signal),
    attachment: async (id, file, signal) => await raw.attachment(id, file, signal),
    submit: async (input, signal) => await raw.submit(input, signal),
    runs: async (filter, signal) => {
      const items = await raw.runs(filter, signal);
      return items.map((run) => shapeRunSummary(run, store.getSnapshot()));
    },
    run: async (id, signal) => shapeRunDetails(await raw.run(id, signal), store.getSnapshot()),
    logout: async (signal) => {
      await raw.logout(signal);
    },
    ...buildOptionalSessionFields(raw, store, depth),
  };
};

const loadLiveCatalog = async (
  baseProvider: ContestProvider,
  instance: InstanceRef,
  signal?: AbortSignal,
): Promise<readonly ContestSummary[]> => {
  const now = Date.now();
  const summaries = await Promise.all(
    SEEDED_CONTEST_IDS.map(async (contestId) => {
      const info = await baseProvider.contestInfo({ instance, contestId }, signal);
      // Seeded contest 3 ("BJ Closed") starts in the future so it showcases the upcoming section.
      return contestId === "3"
        ? { ...info, startsAt: now + 7 * ONE_DAY_MS }
        : { ...info, endsAt: now + 10 * ONE_DAY_MS };
    }),
  );
  return summaries;
};

/** Creates the live catalog + feature-toggling SiteAdapters for the local dev workbench. */
export const createDevAdapters = (
  baseProvider: ContestProvider,
  store: DevTweaksStore,
): {
  readonly adapters: readonly SiteAdapter[];
  readonly registry: DecoratedSessionRegistry;
} => {
  const rawSessions = new Map<string, ContestSession>();

  const registry: DecoratedSessionRegistry = {
    decorate: (raw) => decorateSessionFields(raw, store),
    activeRawSessions: () => [...rawSessions.values()],
  };

  const catalogAdapter: SiteAdapter = {
    id: "dev-catalog",
    matches: () => store.getSnapshot().features.catalog,
    catalog: ({ instance }) => ({
      load: async (signal) => await loadLiveCatalog(baseProvider, instance, signal),
    }),
    decorate: (session) => session,
  };

  const sessionAdapter: SiteAdapter = {
    id: "dev-session",
    matches: () => true,
    decorate: (session) => {
      const key = `${session.ref.instance.origin}:${session.ref.contestId}`;
      rawSessions.set(key, session);
      return decorateSessionFields(session, store);
    },
  };

  return { adapters: [catalogAdapter, sessionAdapter], registry };
};
