import type { ContestRef, RunId, RunSummary, Verdict } from "@better-judge/contract";

import { useRunQuery } from "./session-queries.ts";
import { isPollableVerdict } from "./verdict-format.ts";

export const findActiveRun = (
  runs: readonly RunSummary[] | undefined,
  excludedId: null | RunId = null,
): RunSummary | undefined => {
  let active: RunSummary | undefined;
  const list = runs ?? [];
  for (const run of list) {
    if (run.id === excludedId || !isPollableVerdict(run.verdict)) {
      continue;
    }
    if (active === undefined || run.submittedAt >= active.submittedAt) {
      active = run;
    }
  }
  return active;
};

const hasPriority = (id: null | RunId, verdict: undefined | Verdict, isError: boolean): boolean =>
  id !== null && (verdict === undefined ? !isError : isPollableVerdict(verdict));

// A receipt can precede both lists. Wait for its own verdict before starting a
// background poll, unless the details query ends in error with no known verdict.
export const useWorkspaceRunPolling = (
  ref: ContestRef,
  runs: readonly RunSummary[] | undefined,
  openRunId: null | RunId,
): void => {
  const initialVerdict = runs?.find((run) => run.id === openRunId)?.verdict;
  const opened = useRunQuery(ref, openRunId ?? undefined, {
    ...(initialVerdict !== undefined && { initialVerdict }),
  });
  const verdict = opened.data?.verdict ?? initialVerdict;
  const active = hasPriority(openRunId, verdict, opened.isError)
    ? undefined
    : findActiveRun(runs, openRunId);
  useRunQuery(ref, active?.id, {
    includeSource: false,
    ...(active !== undefined && { initialVerdict: active.verdict }),
  });
};
