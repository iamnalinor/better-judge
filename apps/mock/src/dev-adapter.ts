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
  Standings,
  Verdict,
} from "@better-judge/contract";

import type { DevDeadlineMode, DevTweaks, DevTweaksStore } from "./dev-tweaks.ts";

import { seedLanguage } from "./seed-languages.ts";

export const DEFAULT_DEV_CONTEST_ID = "1";
const SEEDED_CONTEST_IDS = [DEFAULT_DEV_CONTEST_ID, "2", "3"] as const;
const ONE_HOUR_MS = 3_600_000;
const ONE_DAY_MS = 24 * ONE_HOUR_MS;

const DEADLINE_OFFSET: Record<Exclude<DevDeadlineMode, "off">, number> = {
  open: 5 * ONE_DAY_MS,
  day: 9 * ONE_HOUR_MS + (41 * 60 + 27) * 1000,
  hour: (47 * 60 + 12) * 1000,
  closed: -2 * ONE_HOUR_MS,
};

const buildDeadlines = (mode: DevDeadlineMode, nowMs: number): readonly DeadlineNote[] =>
  mode === "off"
    ? []
    : [
        {
          at: nowMs + DEADLINE_OFFSET[mode],
          title: "Дедлайн",
          note: "после — посылки не принимаются",
          blocksSubmission: true,
        },
      ];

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

const buildDemoStandings = async (
  session: ContestSession,
  signal?: AbortSignal,
): Promise<Standings> => {
  const { problems } = await session.status({ signal });
  return {
    problems,
    rows: [1, 2].map((place) => {
      const solved = Math.min(problems.length, 3 - place);
      return {
        place: String(place),
        displayName: `Участник ${place}`,
        solved,
        penalty: place * 30,
        isCurrentUser: false,
        cells: problems.slice(0, solved).map((problem) => ({
          problemId: problem.id,
          verdict: { kind: "OK" },
        })),
      };
    }),
    frozen: false,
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
  readonly register: (raw: ContestSession) => ContestSession;
  readonly activeRawSessions: () => readonly ContestSession[];
};

const buildVariantOption = (raw: ContestSession, isEnabled: boolean): Partial<ContestSession> => {
  if (!isEnabled) {
    return {};
  }
  return {
    variant: raw.variant ?? {
      load: async (signal) => {
        const status = await raw.status({ signal });
        return status.problems.slice(0, 2).map((p) => p.id);
      },
    },
  };
};

const buildOptionalSessionFields = (
  raw: ContestSession,
  store: DevTweaksStore,
): Partial<ContestSession> => {
  const tweaks = store.getSnapshot();
  return {
    ...(raw.clars !== undefined && { clars: raw.clars }),
    ...(raw.compilerOptions !== undefined && { compilerOptions: raw.compilerOptions }),
    ...(tweaks.features.demoStandings
      ? { standings: { load: (signal) => buildDemoStandings(raw, signal) } }
      : raw.standings !== undefined && { standings: raw.standings }),
    ...(tweaks.features.deadlines !== "off" && {
      deadlines: {
        load: async (signal) => {
          const status = await raw.status({ signal });
          const nowMs = Date.now() + (status.clockOffsetMs ?? 0);
          return buildDeadlines(store.getSnapshot().features.deadlines, nowMs);
        },
      },
    }),
    ...buildVariantOption(raw, tweaks.features.variant),
  };
};

const decorateSessionFields = (
  raw: ContestSession,
  store: DevTweaksStore,
  isLocalSeed: boolean,
): Omit<ContestSession, "logout" | "protocolDepth"> => {
  return {
    ref: raw.ref,
    user: raw.user,
    status: async (request) => {
      const status = await raw.status(request);
      return isLocalSeed &&
        status.ref.contestId === DEFAULT_DEV_CONTEST_ID &&
        status.title === "BJ Full"
        ? { ...status, languages: status.languages.map((item) => seedLanguage(item)) }
        : status;
    },
    problem: async (id, signal) => await decorateProblem(raw, store, { id, signal }),
    statement: async (id, signal) => await raw.statement(id, signal),
    attachment: async (id, file, signal) => await raw.attachment(id, file, signal),
    submit: async (input, signal) => await raw.submit(input, signal),
    runs: async (filter, signal) => {
      const items = await raw.runs(filter, signal);
      return items.map((run) => shapeRunSummary(run, store.getSnapshot()));
    },
    run: async (id, signal) => shapeRunDetails(await raw.run(id, signal), store.getSnapshot()),
    ...buildOptionalSessionFields(raw, store),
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
  isLocalSeed = false,
): {
  readonly adapters: readonly SiteAdapter[];
  readonly registry: DecoratedSessionRegistry;
} => {
  const rawSessions = new Map<string, ContestSession>();
  const sessionKey = ({ ref }: ContestSession): string =>
    JSON.stringify([ref.instance.origin, ref.instance.entryPath, ref.contestId]);

  const decorate = (raw: ContestSession): ContestSession => {
    const { protocolDepthOverride } = store.getSnapshot();
    const session: ContestSession = {
      ...decorateSessionFields(raw, store, isLocalSeed),
      get protocolDepth() {
        return protocolDepthOverride === "server" ? raw.protocolDepth : protocolDepthOverride;
      },
      logout: async (signal) => {
        const key = sessionKey(raw);
        if (rawSessions.get(key) === raw) {
          rawSessions.delete(key);
        }
        await raw.logout(signal);
      },
    };
    // These capabilities may first appear after a status or run response.
    Object.defineProperties(session, {
      customRun: { enumerable: true, get: () => raw.customRun },
      runTest: {
        enumerable: true,
        get: () => (session.protocolDepth === "testData" ? raw.runTest : undefined),
      },
    });
    return session;
  };

  const registry: DecoratedSessionRegistry = {
    decorate,
    register: (raw) => {
      rawSessions.set(sessionKey(raw), raw);
      return decorate(raw);
    },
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
    decorate: registry.register,
  };

  return { adapters: [catalogAdapter, sessionAdapter], registry };
};
