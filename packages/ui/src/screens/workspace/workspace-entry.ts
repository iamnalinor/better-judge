import { useEffect } from "react";

import type { ContestRef, ProblemId, ProblemSummary, RunSummary } from "@better-judge/contract";

import { useRouterAdapter } from "../../app/contest-app-provider.tsx";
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
    void navigate(`${path}${search}${hash}`, { replace: true });
  }, [activeProblemId, ref, hash, navigate, rawProblemId, router.basePath, search, userId]);
};
