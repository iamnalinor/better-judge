import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { useEffect } from "react";

import {
  type ContestRef,
  type ContestStatus,
  type ProblemDetails,
  type ProblemId,
  type ProblemSummary,
  type RunSummary,
  withProblemResult,
} from "@better-judge/contract";

import { useContestApp, useSession } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { type ProblemResult, problemResults } from "../parts/problem-results.ts";

type Options = {
  readonly ref: ContestRef;
  readonly status: ContestStatus | undefined;
  readonly problems: readonly ProblemSummary[];
  readonly allRuns: readonly RunSummary[] | undefined;
  readonly problemRuns: readonly RunSummary[] | undefined;
  readonly active: ProblemDetails | undefined;
  readonly isWaiting: boolean;
};

export const useSidebarResults = (
  options: Options,
): ReadonlyMap<ProblemId, null | ProblemResult> => {
  const { ref, problems, isWaiting } = options;
  const app = useContestApp();
  const session = useSession(ref);
  const rows = session?.catalogStatus === undefined ? [] : problems;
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
  const next =
    isWaiting || queries.some((query) => query.isFetching)
      ? undefined
      : queries.find((query) => query.isPending)?.refetch;
  useEffect(() => {
    if (next !== undefined) {
      void next({ cancelRefetch: false });
    }
  }, [next]);

  return collectResults(options, queries);
};

const collectResults = (
  { problems, status, active, allRuns, problemRuns }: Options,
  queries: readonly UseQueryResult<ProblemDetails>[],
) => {
  const runs = [...(allRuns ?? []), ...(problemRuns ?? [])];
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
    if (query?.isPending === true) {
      result.set(problem.id, null);
    } else if (value !== undefined && query?.isError !== true) {
      result.set(problem.id, value);
    }
  }
  return result;
};
