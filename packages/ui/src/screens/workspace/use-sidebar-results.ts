import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef } from "react";

import {
  type ContestRef,
  type ContestStatus,
  hasDeferredDiscovery,
  type ProblemDetails,
  type ProblemId,
  type ProblemSummary,
  type RunSummary,
  withProblemResult,
} from "@better-judge/contract";

import { useContestApp, useSession } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { type ProblemResult, problemResults } from "../parts/problem-results.ts";
import { type SidebarFailure, sidebarFailure } from "./sidebar-failure.ts";

type Options = {
  readonly ref: ContestRef;
  readonly status: ContestStatus | undefined;
  readonly problems: readonly ProblemSummary[];
  readonly allRuns: UseQueryResult<readonly RunSummary[]>;
  readonly problemRuns: readonly RunSummary[] | undefined;
  readonly active: ProblemDetails | undefined;
  readonly activeProblemId: ProblemId | undefined;
  readonly isWaiting: boolean;
};

export type SidebarResults = {
  readonly results: ReadonlyMap<ProblemId, null | ProblemResult>;
  readonly isPending: boolean;
  readonly isActivePending: boolean;
  readonly unavailable: ReadonlySet<ProblemId>;
  readonly areRunsUnavailable: boolean;
  readonly failure: (SidebarFailure & { readonly retry: () => Promise<unknown> }) | undefined;
};

export const useSidebarResults = (options: Options): SidebarResults => {
  const { ref, problems, isWaiting, allRuns } = options;
  const app = useContestApp();
  const session = useSession(ref);
  const rows = hasDeferredDiscovery(session) ? problems : [];
  const attempted =
    allRuns.data === undefined ? undefined : new Set(allRuns.data.map((run) => run.problemId));
  // Disabled observers share the active problem's query. Keep at most one background
  // read in flight so a newly selected task never queues behind the whole list.
  const queries = useQueries({
    queries: rows.map(({ id }) => ({
      queryKey: contestQueryKeys.problem(ref, session?.user.id ?? "", id),
      enabled: false,
      throwOnError: false,
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        await app.runWithSession(ref, async (current, sig) => await current.problem(id, sig), {
          signal,
          retryOnSessionExpired: true,
        }),
    })),
  });
  const shouldFetch = (id: ProblemId): boolean => attempted === undefined || attempted.has(id);
  const canScan = !isWaiting && (!allRuns.isPending || allRuns.isError);
  const next =
    !canScan || queries.some((query) => query.isFetching)
      ? undefined
      : queries.find(
          (query, index) =>
            query.isPending && rows[index] !== undefined && shouldFetch(rows[index].id),
        )?.refetch;
  useEffect(() => {
    if (next !== undefined) {
      void next({ cancelRefetch: false });
    }
  }, [next]);

  const diagnostics = useSidebarDiagnostics(options, queries, session?.user.id);
  return collectSidebarResults(options, { queries, shouldFetch }, diagnostics);
};

const useSidebarDiagnostics = (
  { allRuns, problems, ref }: Options,
  queries: readonly UseQueryResult<ProblemDetails>[],
  userId: string | undefined,
) => {
  const app = useContestApp();
  const scope = useRef<AbortSignal | undefined>(undefined);
  useLayoutEffect(() => {
    const controller = new AbortController();
    scope.current = controller.signal;
    return () => {
      controller.abort();
    };
  }, [app, ref.instance.origin, ref.instance.entryPath, ref.contestId, userId]);

  const failed: { problem: ProblemSummary; query: UseQueryResult<ProblemDetails> }[] = [];
  for (const [index, problem] of problems.entries()) {
    const query = queries[index];
    if (query?.isError === true) {
      failed.push({ problem, query });
    }
  }
  const unavailable = new Set<ProblemId>(failed.map(({ problem }) => problem.id));
  const failure = sidebarFailure({
    runsError: allRuns.isError ? allRuns.error : undefined,
    problems: failed.map(({ problem, query }) => ({
      shortName: problem.shortName,
      error: query.error,
    })),
  });
  // One read at a time, like the background scan, so a retry does not flood the server.
  const retry = async () => {
    // A cancelled refetch can resolve normally after its observer unmounts.
    const signal = scope.current;
    const queue = [...(allRuns.isError ? [allRuns] : []), ...failed.map(({ query }) => query)];
    for (const query of queue) {
      if (signal === undefined || signal.aborted || app.getSession(ref)?.user.id !== userId) {
        return;
      }
      await query.refetch();
    }
  };
  return { unavailable, failure: failure === undefined ? undefined : { ...failure, retry } };
};

const collectSidebarResults = (
  options: Options,
  {
    queries,
    shouldFetch,
  }: {
    readonly queries: readonly UseQueryResult<ProblemDetails>[];
    readonly shouldFetch: (id: ProblemId) => boolean;
  },
  errors: Pick<SidebarResults, "failure" | "unavailable">,
): SidebarResults => {
  const { activeProblemId, allRuns, problemRuns, problems } = options;
  const results = collectResults(options, queries, shouldFetch);
  const activeResult = activeProblemId === undefined ? undefined : results.get(activeProblemId);
  const areActiveRunsPending = allRuns.isPending && problemRuns === undefined;
  return {
    ...errors,
    results,
    isPending:
      allRuns.isPending ||
      (activeProblemId !== undefined &&
        queries.some(
          (query, index) =>
            query.isPending && problems[index] !== undefined && shouldFetch(problems[index].id),
        )),
    isActivePending:
      activeResult === null ||
      (activeProblemId !== undefined &&
        activeResult === undefined &&
        areActiveRunsPending &&
        !errors.unavailable.has(activeProblemId)),
    areRunsUnavailable: allRuns.isError && allRuns.data === undefined,
  };
};

const isPendingProblemQuery = (
  query: undefined | UseQueryResult<ProblemDetails>,
  id: ProblemId,
  shouldFetch: (id: ProblemId) => boolean,
): boolean => query?.isPending === true && shouldFetch(id);

const collectResults = (
  { problems, status, active, allRuns, problemRuns }: Options,
  queries: readonly UseQueryResult<ProblemDetails>[],
  shouldFetch: (id: ProblemId) => boolean,
) => {
  const runs = [...(allRuns.data ?? []), ...(problemRuns ?? [])];
  const result = new Map<ProblemId, null | ProblemResult>();
  if (status === undefined) {
    return result;
  }
  const summaries = problems.map((problem, index) => {
    const details = queries[index]?.data;
    return details === undefined ? problem : withProblemResult(problem, details);
  });
  const credited = problemResults({ ...status, problems: summaries }, runs, active);
  for (const [index, problem] of problems.entries()) {
    const query = queries[index];
    const value = credited.get(problem.id);
    if (isPendingProblemQuery(query, problem.id, shouldFetch)) {
      result.set(problem.id, null);
    } else if (value !== undefined && query?.isError !== true) {
      result.set(problem.id, value);
    }
  }
  return result;
};
