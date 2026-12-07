import type { RunId, RunSummary } from "@better-judge/contract";

import { isPollableVerdict } from "./verdict-format.ts";

/**
The one submission a screen polls: the run opened by the user while it is still being judged,
otherwise the most recent one that is. Undefined once every verdict is final.
*/
export const findActiveRun = (
  runs: readonly RunSummary[] | undefined,
  openRunId: null | RunId = null,
): RunSummary | undefined => {
  let active: RunSummary | undefined;
  const list = runs ?? [];
  for (const run of list) {
    if (!isPollableVerdict(run.verdict)) {
      continue;
    }
    if (run.id === openRunId) {
      return run;
    }
    if (active === undefined || run.submittedAt >= active.submittedAt) {
      active = run;
    }
  }
  return active;
};
