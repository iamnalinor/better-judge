import { type QueryClient, QueryObserver } from "@tanstack/react-query";
import { useEffect } from "react";

import type { ContestRef, ProblemId, ProblemSummary, RunSummary } from "@better-judge/contract";

import { useContestApp, useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { contestHref } from "../../router/paths.ts";
import { summarizeProgress } from "../parts/contest-progress.ts";

const lastProblemKey = (ref: ContestRef, userId: string): string =>
  `bj:last-problem:${JSON.stringify([ref.instance.origin, ref.instance.entryPath, ref.contestId, userId])}`;

const loadLastProblem = (ref: ContestRef, userId: string): null | string => {
  try {
    return localStorage.getItem(lastProblemKey(ref, userId));
  } catch {
    return null;
  }
};

const saveLastProblem = (ref: ContestRef, userId: string, problem: ProblemId): void => {
  try {
    localStorage.setItem(lastProblemKey(ref, userId), problem);
  } catch {
    // The contest remains usable when browser storage is unavailable.
  }
};

export const entryProblem = ({
  ref,
  userId,
  problems,
  runs,
  canResumeWhileRunsLoad,
}: {
  readonly ref: ContestRef;
  readonly userId: string | undefined;
  readonly problems: readonly ProblemSummary[];
  readonly runs: readonly RunSummary[] | undefined;
  readonly canResumeWhileRunsLoad: boolean;
}): ProblemSummary | undefined => {
  if (!canResumeWhileRunsLoad && runs === undefined) {
    return undefined;
  }
  const last = userId === undefined ? null : loadLastProblem(ref, userId);
  const lastProblem = problems.find((problem) => problem.id === last);
  if (lastProblem !== undefined) {
    return lastProblem;
  }
  if (runs === undefined) {
    return undefined;
  }
  const { solved } = summarizeProgress(runs, problems);
  return problems.find((problem) => !solved.has(problem.id)) ?? problems[0];
};

/** A read that has not settled by then is let go, so a hung request is not kept forever. */
const HOLD_LIMIT_MS = 30_000;

/**
Hosts may render the contest and problem routes with separate components, so the entry's redirect
can unmount this workspace and cancel its reads just before the next one asks for the same data.
Observing the reads still in flight until they settle lets the next workspace join them.
*/
export const holdReadsInFlight = (client: QueryClient, ref: ContestRef): void => {
  const cache = client.getQueryCache();
  const reads = cache.findAll({
    queryKey: contestQueryKeys.contestScope(ref),
    fetchStatus: "fetching",
  });
  for (const query of reads) {
    // The observer writes its options into the query, so it starts from the query's own ones.
    const observer = new QueryObserver(client, {
      ...query.options,
      queryKey: query.queryKey,
      enabled: false,
    });
    const stopHolding = observer.subscribe(() => undefined);
    // The cache reports every state change, whatever the host's notifyOnChangeProps.
    const stopWatching = cache.subscribe((event) => {
      if (event.query === query && query.state.fetchStatus === "idle") {
        release();
      }
    });
    const timer = setTimeout(() => {
      release();
    }, HOLD_LIMIT_MS);
    function release(): void {
      clearTimeout(timer);
      stopWatching();
      stopHolding();
    }
  }
};

export const useWorkspaceEntry = ({
  ref,
  userId,
  activeProblemId,
  rawProblemId,
}: {
  readonly ref: ContestRef;
  readonly userId: string | undefined;
  readonly activeProblemId: ProblemId | undefined;
  readonly rawProblemId: string | undefined;
}): void => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const { search, hash } = router.useLocation();
  useEffect(() => {
    if (activeProblemId === undefined || userId === undefined) {
      return;
    }
    saveLastProblem(ref, userId, activeProblemId);
    if (rawProblemId !== undefined) {
      return;
    }
    const path = contestHref.problem(router.basePath, ref.contestId, activeProblemId);
    holdReadsInFlight(app.queryClient, ref);
    void navigate(`${path}${search}${hash}`, { replace: true });
  }, [activeProblemId, app, ref, hash, navigate, rawProblemId, router.basePath, search, userId]);
};
