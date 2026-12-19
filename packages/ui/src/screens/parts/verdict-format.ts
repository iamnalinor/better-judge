import type { RunSummary, Verdict } from "@better-judge/contract";

import { hasFailedTest, isTransitionalVerdict, verdictInfo } from "../../kit/display/verdict.tsx";
import { plural } from "./format.ts";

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

type RunVerdictSlice = Pick<
  RunSummary,
  "failedTest" | "passedTests" | "score" | "showScores" | "verdict"
>;

// Judges that count passed tests run them all, so the count does not name the failed test.
const passedTestsText = (count: number): string =>
  `${plural(count, ["пройден", "пройдено", "пройдено"])} ${String(count)} ${plural(count, ["тест", "теста", "тестов"])}`;

export const verdictDetailText = (run: RunVerdictSlice): null | string => {
  if (run.showScores !== false && run.verdict.kind === "PT" && run.score !== undefined) {
    return String(run.score);
  }
  if (!hasFailedTest(run.verdict)) {
    return null;
  }
  if (run.failedTest !== undefined && run.failedTest > 0) {
    return `тест ${String(run.failedTest)}`;
  }
  return run.passedTests === undefined || run.passedTests < 0
    ? null
    : passedTestsText(run.passedTests);
};

export const verdictShortLabel = (run: RunVerdictSlice): string => {
  const meta = verdictInfo(run.verdict);
  if (run.showScores === false) {
    return meta.code;
  }
  if (run.verdict.kind === "PT" && run.score !== undefined) {
    return String(run.score);
  }
  if (hasFailedTest(run.verdict) && run.failedTest !== undefined && run.failedTest > 0) {
    return `${meta.code} ${run.failedTest}`;
  }
  return meta.code;
};

export const verdictTooltip = (run: RunVerdictSlice): string => {
  const meta = verdictInfo(run.verdict);
  const detail = verdictDetailText(run);
  return detail === null ? meta.ru : `${meta.ru} · ${detail}`;
};
