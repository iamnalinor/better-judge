import type { RunSummary, Verdict } from "@better-judge/contract";

import { type Messages, ru } from "../../i18n/messages.ts";
import { hasFailedTest, isTransitionalVerdict, verdictInfo } from "../../kit/display/verdict.tsx";

const TRANSITIONAL_BACKOFF_MS = [1500, 2250, 3000] as const;
const SLOW_POLL_INTERVAL_MS = 20_000;

export type RunPollDelay = null | number;

export const isWaitingVerdict = (verdict: Verdict): boolean =>
  verdict.kind === "PENDING" || verdict.kind === "PR";

/** True when a submission verdict has not yet reached a terminal outcome and should be polled. */
export const isPollableVerdict = (verdict: Verdict): boolean =>
  isTransitionalVerdict(verdict) || isWaitingVerdict(verdict);

/** Computes next polling delay (ms) based on verdict category and poll step, or null to stop. */
export const nextRunPollDelayMs = (verdict: Verdict, pollStep: number): RunPollDelay => {
  if (isTransitionalVerdict(verdict)) {
    const idx = Math.min(Math.max(0, pollStep), TRANSITIONAL_BACKOFF_MS.length - 1);
    return TRANSITIONAL_BACKOFF_MS[idx] ?? 3000;
  }
  return isWaitingVerdict(verdict) ? SLOW_POLL_INTERVAL_MS : null;
};

type RunVerdictSlice = Pick<RunSummary, "failedTest" | "score" | "showScores" | "verdict">;

export const verdictDetailText = (run: RunVerdictSlice, m: Messages = ru): null | string => {
  if (run.showScores !== false && run.verdict.kind === "PT" && run.score !== undefined) {
    return m.number(run.score);
  }
  if (!hasFailedTest(run.verdict)) {
    return null;
  }
  // Only a known test number goes into the verdict: judges that count passed tests run them all,
  // so the count does not name the failed one. The count stays in the run's statistics.
  return run.failedTest !== undefined && run.failedTest > 0 ? m.failedTest(run.failedTest) : null;
};

export const verdictShortLabel = (run: RunVerdictSlice, m: Messages = ru): string => {
  const meta = verdictInfo(run.verdict, m);
  if (run.showScores === false) {
    return meta.code;
  }
  if (run.verdict.kind === "PT" && run.score !== undefined) {
    return m.number(run.score);
  }
  if (hasFailedTest(run.verdict) && run.failedTest !== undefined && run.failedTest > 0) {
    return `${meta.code} ${run.failedTest}`;
  }
  return meta.code;
};

export const verdictTooltip = (run: RunVerdictSlice, m: Messages = ru): string => {
  const meta = verdictInfo(run.verdict, m);
  const detail = verdictDetailText(run, m);
  return detail === null ? meta.label : `${meta.label} · ${detail}`;
};
