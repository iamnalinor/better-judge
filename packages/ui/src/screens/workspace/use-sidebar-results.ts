import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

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
import { useMessages } from "../../i18n/messages.ts";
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

  const { retrying, ...diagnostics } = useSidebarDiagnostics(options, queries, session?.user.id);
  const isRetried = (id: ProblemId): boolean => retrying?.problems.has(id) === true;
  return collectSidebarResults(
    options,
    { queries, shouldFetch, isRetried, areRunsRetried: retrying?.runs === true },
    {
      ...diagnostics,
      unavailable: new Set([
        ...diagnostics.unavailable,
        ...problems
          .filter(({ id }, index) => isRetried(id) && queries[index]?.isPending === true)
          .map(({ id }) => id),
      ]),
    },
  );
};

const useSidebarDiagnostics = (
  { allRuns, problems, ref }: Options,
  queries: readonly UseQueryResult<ProblemDetails>[],
  userId: string | undefined,
) => {
  const app = useContestApp();
  const scopeRef = useRef<AbortSignal | undefined>(undefined);
  // What failed when the reader pressed retry. A repeated read with nothing cached turns pending
  // and clears its error: until the queue settles, those rows keep their names and the panel its button.
  type RetrySnapshot = {
    readonly failure: Parameters<typeof sidebarFailure>[0];
    readonly runs: boolean;
    readonly problems: ReadonlySet<ProblemId>;
  };
  const [retrying, setRetrying] = useState<RetrySnapshot>();
  useLayoutEffect(() => {
    const controller = new AbortController();
    scopeRef.current = controller.signal;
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
  const failure = {
    runsError: allRuns.isError ? allRuns.error : undefined,
    problems: failed.map(({ problem, query }) => ({
      shortName: problem.shortName,
      error: query.error,
    })),
  };
  // One read at a time, like the background scan, so a retry does not flood the server.
  const retry = async () => {
    // A cancelled refetch can resolve normally after its observer unmounts.
    const signal = scopeRef.current;
    const queue = [...(allRuns.isError ? [allRuns] : []), ...failed.map(({ query }) => query)];
    const snapshot = { failure, runs: allRuns.isError, problems: unavailable };
    setRetrying(snapshot);
    try {
      for (const query of queue) {
        if (signal === undefined || signal.aborted || app.getSession(ref)?.user.id !== userId) {
          return;
        }
        await query.refetch();
      }
    } finally {
      setRetrying((current) => (current === snapshot ? undefined : current));
    }
  };
  // While the queue runs, the panel keeps the sentence the reader acted on.
  const shown = sidebarFailure(retrying?.failure ?? failure, useMessages());
  return {
    unavailable,
    retrying,
    failure: shown === undefined ? undefined : { ...shown, retry },
  };
};

type Scan = {
  readonly queries: readonly UseQueryResult<ProblemDetails>[];
  readonly shouldFetch: (id: ProblemId) => boolean;
  /** Failed reads the reader is repeating: unavailable rows, not loading ones. */
  readonly isRetried: (id: ProblemId) => boolean;
  readonly areRunsRetried: boolean;
};

const isProblemLoading = (
  { activeProblemId, problems }: Options,
  { queries, shouldFetch, isRetried }: Scan,
): boolean =>
  activeProblemId !== undefined &&
  queries.some((query, index) => {
    const id = problems[index]?.id;
    return query.isPending && id !== undefined && shouldFetch(id) && !isRetried(id);
  });

const collectSidebarResults = (
  options: Options,
  scan: Scan,
  errors: Pick<SidebarResults, "failure" | "unavailable">,
): SidebarResults => {
  const { activeProblemId, allRuns, problemRuns } = options;
  const results = collectResults(options, scan);
  const areRunsPending = allRuns.isPending && !scan.areRunsRetried;
  const isActiveWaitingForRuns = (id: ProblemId): boolean =>
    areRunsPending && problemRuns === undefined && !errors.unavailable.has(id);
  const activeResult = activeProblemId === undefined ? undefined : results.get(activeProblemId);
  return {
    ...errors,
    results,
    isPending: areRunsPending || isProblemLoading(options, scan),
    isActivePending:
      activeResult === null ||
      (activeProblemId !== undefined &&
        activeResult === undefined &&
        isActiveWaitingForRuns(activeProblemId)),
    areRunsUnavailable: (allRuns.isError || scan.areRunsRetried) && allRuns.data === undefined,
  };
};

const isPendingProblemQuery = (
  query: undefined | UseQueryResult<ProblemDetails>,
  id: ProblemId,
  shouldFetch: (id: ProblemId) => boolean,
): boolean => query?.isPending === true && shouldFetch(id);

const collectResults = (
  { problems, status, active, allRuns, problemRuns }: Options,
  { queries, shouldFetch, isRetried }: Scan,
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
      // A repeated failed read stays unavailable until it settles, not a loading row.
      if (!isRetried(problem.id)) {
        result.set(problem.id, null);
      }
    } else if (value !== undefined && query?.isError !== true) {
      result.set(problem.id, value);
    }
  }
  return result;
};
