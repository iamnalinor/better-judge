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

/**
Hosts may render the contest and problem routes with separate components, so the entry's redirect
can unmount this workspace and cancel its reads just before the next one asks for the same data.
Observing the reads still in flight until they settle lets the next workspace join them.
*/
const holdReadsInFlight = (client: QueryClient, ref: ContestRef): void => {
  const reads = client
    .getQueryCache()
    .findAll({ queryKey: contestQueryKeys.contestScope(ref), fetchStatus: "fetching" });
  for (const { queryKey } of reads) {
    const observer = new QueryObserver(client, { queryKey, enabled: false });
    let isHeld = true;
    const release = observer.subscribe((result) => {
      if (isHeld && result.fetchStatus === "idle") {
        isHeld = false;
        release();
      }
    });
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
