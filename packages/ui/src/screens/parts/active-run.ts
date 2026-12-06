import type { RunSummary } from "@better-judge/contract";

import { isPollableVerdict } from "./verdict-format.ts";

/** The most recent submission that is still being judged, or undefined once every verdict is final. */
export const findActiveRun = (runs: readonly RunSummary[] | undefined): RunSummary | undefined => {
  let active: RunSummary | undefined;
  const list = runs ?? [];
  for (const run of list) {
    if (
      isPollableVerdict(run.verdict) &&
      (active === undefined || run.submittedAt >= active.submittedAt)
    ) {
      active = run;
    }
  }
  return active;
};
