import { useQuery, type UseQueryResult } from "@tanstack/react-query";

import {
  problemId as brandProblemId,
  runId as brandRunId,
  type ContestRef,
  type ContestSession,
  type ContestStatus,
  type DeadlineNote,
  type ProblemDetails,
  type ProblemId,
  type ProblemSummary,
  type RunDetails,
  type RunId,
  type RunSummary,
  type Standings,
  type Statement,
  type Verdict,
} from "@better-judge/contract";

import { useContestApp, useSessionUser } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { CATALOG_FRESH_MS, catalogSeed } from "./catalog-seed.ts";
import { refreshProblemResult } from "./refresh-problem-result.ts";
import { useRunSummaryCache } from "./run-summary-cache.ts";
import { useSessionQueryContext } from "./session-query-context.ts";
import { useIsDocumentVisible } from "./use-now.ts";
import { useIsPollerOwner } from "./use-poller-owner.ts";
import { isPollableVerdict, nextRunPollDelayMs, type RunPollDelay } from "./verdict-format.ts";

// Keep contest data warm across tab switches and back-navigation; live polling and submit
// invalidations refresh active runs independently.
const CONTEST_QUERY_STALE_MS = 20_000;
const META_QUERY_STALE_MS = 60_000;

export const useContestStatusQuery = (
  ref: ContestRef | undefined,
): UseQueryResult<ContestStatus> => {
  const { safeRef, read } = useSessionQueryContext(ref);
  const user = useSessionUser(safeRef);
  const isEnabled = ref !== undefined && user !== undefined;
  return useQuery({
    queryKey: contestQueryKeys.status(safeRef, user?.id ?? ""),
    staleTime: CONTEST_QUERY_STALE_MS,
    enabled: isEnabled,
    queryFn: async ({ signal }) =>
      await read(async (session, sig) => await session.status({ signal: sig }), signal),
  });
};

const useProblemSessionQuery = <T>(
  ref: ContestRef | undefined,
  problemId: ProblemId | undefined,
  query: {
    readonly key: typeof contestQueryKeys.problem | typeof contestQueryKeys.statement;
    readonly load: (session: ContestSession, id: ProblemId, signal?: AbortSignal) => Promise<T>;
  },
): UseQueryResult<T> => {
  const { safeRef, read } = useSessionQueryContext(ref);
  const user = useSessionUser(safeRef);
  const safeProblemId = problemId ?? brandProblemId("");
  return useQuery({
    queryKey: query.key(safeRef, user?.id ?? "", safeProblemId),
    staleTime: CONTEST_QUERY_STALE_MS,
    enabled: ref !== undefined && user !== undefined && problemId !== undefined,
    queryFn: async ({ signal }) =>
      await read(async (session, sig) => await query.load(session, safeProblemId, sig), signal),
  });
};

export const useProblemQuery = (
  ref: ContestRef | undefined,
  problemId: ProblemId | undefined,
): UseQueryResult<ProblemDetails> =>
  useProblemSessionQuery(ref, problemId, {
    key: contestQueryKeys.problem,
    load: async (session, id, signal) => await session.problem(id, signal),
  });

export const useStatementQuery = (
  ref: ContestRef | undefined,
  problemId: ProblemId | undefined,
): UseQueryResult<Statement> =>
  useProblemSessionQuery(ref, problemId, {
    key: contestQueryKeys.statement,
    load: async (session, id, signal) => await session.statement(id, signal),
  });

export const useRunsQuery = (
  ref: ContestRef | undefined,
  problemId?: ProblemId,
): UseQueryResult<readonly RunSummary[]> => {
  const { safeRef, read } = useSessionQueryContext(ref);
  const app = useContestApp();
  const userId = useSessionUser(safeRef)?.id;
  const isEnabled = ref !== undefined && userId !== undefined;
  return useQuery({
    queryKey: contestQueryKeys.runs(safeRef, userId ?? "", problemId),
    staleTime: CATALOG_FRESH_MS,
    enabled: isEnabled,
    ...(problemId === undefined && catalogSeed(app, { ref: safeRef, userId }, (seed) => seed.runs)),
    queryFn: async ({ signal }) => {
      const version = app.getLogoutEpoch(safeRef);
      const runs = await read(
        async (session, sig) =>
          await session.runs(problemId === undefined ? {} : { problemId }, sig),
        signal,
      );
      if (userId !== undefined && !signal.aborted) {
        for (const run of runs) {
          void refreshProblemResult(app, { ref: safeRef, userId, version }, run);
        }
      }
      return runs;
    },
  });
};

export const useDeadlinesQuery = (
  ref: ContestRef | undefined,
): UseQueryResult<readonly DeadlineNote[]> => {
  const { app, safeRef, session } = useSessionQueryContext(ref, true);
  const isEnabled = ref !== undefined && session?.deadlines !== undefined;
  return useQuery<readonly DeadlineNote[]>({
    queryKey: contestQueryKeys.deadlines(safeRef, session?.user.id ?? ""),
    staleTime: CATALOG_FRESH_MS,
    enabled: isEnabled,
    select: (loaded) => session?.publication?.selectDeadlines(loaded) ?? loaded,
    ...catalogSeed(app, { ref: safeRef, userId: session?.user.id }, (seed) => seed.loadedDeadlines),
    queryFn: async ({ signal }) =>
      await app.runWithSession(
        safeRef,
        async (active, sig) =>
          active.deadlines === undefined ? [] : await active.deadlines.load(sig),
        { retryOnSessionExpired: true, signal, source: "judge" },
      ),
  });
};

export const useVariantQuery = (
  ref: ContestRef | undefined,
): UseQueryResult<readonly ProblemId[]> => {
  const { safeRef, read, session, revision } = useSessionQueryContext(ref, true);
  const user = useSessionUser(safeRef);
  const hasVariant = session?.variant !== undefined;
  const status = useContestStatusQuery(hasVariant ? ref : undefined);
  const isEnabled = ref !== undefined && hasVariant && status.data !== undefined;
  return useQuery({
    queryKey: [
      ...contestQueryKeys.variant(safeRef, user?.id ?? ""),
      user?.displayName ?? "",
      ...revision,
    ],
    staleTime: META_QUERY_STALE_MS,
    enabled: isEnabled,
    queryFn: async ({ signal }) =>
      await read(
        async (active, sig) =>
          active.variant === undefined ? [] : await active.variant.load(sig, status.data?.problems),
        signal,
      ),
  });
};

export const useStandingsAvailability = (ref: ContestRef | undefined): UseQueryResult<boolean> => {
  const { safeRef, read, session, tableRevision } = useSessionQueryContext(ref, true);
  const user = useSessionUser(safeRef);
  return useQuery({
    queryKey: [
      ...contestQueryKeys.standingsAvailability(safeRef, user?.id ?? ""),
      user?.displayName ?? "",
      ...tableRevision,
    ],
    enabled: ref !== undefined && session?.standings?.isAvailable !== undefined,
    staleTime: CONTEST_QUERY_STALE_MS,
    queryFn: async ({ signal }) =>
      await read(
        async (active, sig) => (await active.standings?.isAvailable?.(sig)) ?? false,
        signal,
      ),
  });
};

export const useStandingsQuery = (
  ref: ContestRef | undefined,
  knownProblems?: readonly ProblemSummary[],
): UseQueryResult<Standings> => {
  const { safeRef, read, session, tableRevision, app } = useSessionQueryContext(ref, true);
  const isEnabled = ref !== undefined && session?.standings !== undefined;
  return useQuery({
    queryKey: [
      ...contestQueryKeys.standings(
        safeRef,
        session?.user.id ?? "",
        app.getSessionVersion(safeRef),
      ),
      ...tableRevision,
    ],
    staleTime: CONTEST_QUERY_STALE_MS,
    enabled: isEnabled,
    queryFn: async ({ signal }) =>
      await read(async (active, sig) => {
        if (active.standings === undefined) {
          throw new Error("Standings feature is unavailable");
        }
        return knownProblems === undefined
          ? await active.standings.load(sig)
          : await active.standings.load(sig, knownProblems);
      }, signal),
  });
};

const computePollDelay = (
  canPoll: boolean,
  verdict: undefined | Verdict,
  dataUpdateCount: number,
): RunPollDelay =>
  !canPoll || verdict === undefined || !isPollableVerdict(verdict)
    ? null
    : nextRunPollDelayMs(verdict, Math.max(0, dataUpdateCount - 1));

const useCanPollRun = ({
  ref,
  userId,
  id,
  enabled,
}: {
  readonly ref: ContestRef;
  readonly userId: string | undefined;
  readonly id: RunId | undefined;
  readonly enabled: boolean;
}): boolean => {
  const key =
    enabled && userId !== undefined && id !== undefined
      ? JSON.stringify(contestQueryKeys.run(ref, userId, id))
      : null;
  const isOwner = useIsPollerOwner(key);
  const isVisible = useIsDocumentVisible();
  return key !== null && isOwner && isVisible;
};

const hasRunTarget = (
  ref: ContestRef | undefined,
  userId: string | undefined,
  id: RunId | undefined,
): boolean => ref !== undefined && userId !== undefined && id !== undefined;

// Details answered within one polling step count as fresh: a second view of a run that is already
// being observed (the workspace panel under the polled run) shows them without asking again.
const RUN_DETAILS_FRESH_MS = 1500;

const mergePolledRunDetails = (previous: RunDetails, details: RunDetails): RunDetails => {
  if (details.source !== undefined || details.sourceError !== undefined) {
    return details;
  }
  // A status-only response says nothing about the last attempt to read the source.
  return {
    ...details,
    ...(previous.source !== undefined && { source: previous.source }),
    ...(previous.sourceError !== undefined && { sourceError: previous.sourceError }),
  };
};

export const useRunQuery = (
  ref: ContestRef | undefined,
  id: RunId | undefined,
  options?: {
    readonly initialVerdict?: Verdict;
    readonly poll?: boolean;
    readonly includeSource?: boolean;
  },
): UseQueryResult<RunDetails> => {
  const { safeRef, read } = useSessionQueryContext(ref);
  const userId = useSessionUser(safeRef)?.id;
  const isEnabled = hasRunTarget(ref, userId, id);
  const app = useContestApp();
  const shouldIncludeSource = options?.includeSource ?? true;
  const canPoll = useCanPollRun({
    ref: safeRef,
    userId,
    id,
    enabled: isEnabled && (options?.poll ?? true),
  });
  const safeRunId = id ?? brandRunId("");

  const baseKey = contestQueryKeys.run(safeRef, userId ?? "", safeRunId);
  const query = useQuery<RunDetails>({
    queryKey: shouldIncludeSource ? baseKey : ([...baseKey, "status"] as const),
    enabled: isEnabled,
    refetchIntervalInBackground: false,
    refetchInterval: (currentQuery) =>
      computePollDelay(
        canPoll,
        currentQuery.state.data?.verdict ?? options?.initialVerdict,
        currentQuery.state.dataUpdateCount,
      ) ?? false,
    queryFn: async ({ signal }) => {
      const version = app.getLogoutEpoch(safeRef);
      const details = await read(
        async (session, sig) =>
          shouldIncludeSource
            ? await session.run(safeRunId, sig)
            : await session.run(safeRunId, {
                includeSource: false,
                ...(sig !== undefined && { signal: sig }),
              }),
        signal,
      );
      if (userId !== undefined && !signal.aborted) {
        if (!shouldIncludeSource) {
          app.queryClient.setQueryData<RunDetails>(baseKey, (previous) =>
            previous === undefined ? undefined : mergePolledRunDetails(previous, details),
          );
        }
        void refreshProblemResult(app, { ref: safeRef, userId, version }, details);
      }
      return details;
    },
    staleTime: RUN_DETAILS_FRESH_MS,
  });

  useRunSummaryCache(ref, userId, query.data);

  return query;
};
