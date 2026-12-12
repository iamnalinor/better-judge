import { useEffect } from "react";

import type { ContestRef, RunDetails, RunSummary } from "@better-judge/contract";

import { useContestApp } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";

const toRunSummary = (details: RunDetails): RunSummary => ({
  id: details.id,
  problemId: details.problemId,
  submittedAt: details.submittedAt,
  verdict: details.verdict,
  ...(details.languageId !== undefined && { languageId: details.languageId }),
  ...(details.timeMs !== undefined && { timeMs: details.timeMs }),
  ...(details.memoryBytes !== undefined && { memoryBytes: details.memoryBytes }),
  ...(details.failedTest !== undefined && { failedTest: details.failedTest }),
  ...(details.passedTests !== undefined && { passedTests: details.passedTests }),
  ...(details.score !== undefined && { score: details.score }),
  ...(details.showScores !== undefined && { showScores: details.showScores }),
});

export const useRunSummaryCache = (
  ref: ContestRef | undefined,
  userId: string | undefined,
  details: RunDetails | undefined,
): void => {
  const app = useContestApp();
  useEffect(() => {
    if (details === undefined || ref === undefined || userId === undefined) {
      return;
    }
    const summary = toRunSummary(details);
    // Fields missing from the details keep the value the list already has.
    const updateList = (
      list: readonly RunSummary[] | undefined,
    ): readonly RunSummary[] | undefined =>
      list?.map((item) => (item.id === summary.id ? { ...item, ...summary } : item));
    app.queryClient.setQueryData(contestQueryKeys.runs(ref, userId), updateList);
    app.queryClient.setQueryData(contestQueryKeys.runs(ref, userId, details.problemId), updateList);
  }, [app.queryClient, details, ref, userId]);
};
