import type { ContestRef } from "../refs.ts";
import type { Language } from "./language.ts";
import type { ProblemSummary } from "./problem.ts";

export type ContestSummary = {
  readonly ref: ContestRef;
  readonly title: string;
  /** Milliseconds since the Unix epoch. */
  readonly startsAt?: number;
  /** Milliseconds since the Unix epoch. */
  readonly endsAt?: number;
};

type ContestClock =
  | { readonly serverTime: number; readonly clockOffsetMs: number }
  | { readonly serverTime?: never; readonly clockOffsetMs?: never };

/** Times are Unix milliseconds. Anchor serverTime to a monotonic clock at receipt.
clockOffsetMs is server time minus client wall time. Offline collections may have no clock or phase. */
export type ContestStatus = ContestClock &
  ContestSummary & {
    readonly scoreSystem?: "binary" | "points";
    /** Site display policy for personal results. Scoring and standings still use the original data. */
    readonly showScores?: false;
    readonly phase?: "finished" | "frozen" | "notStarted" | "running";
    readonly problems: readonly ProblemSummary[];
    readonly languages: readonly Language[];
  };
