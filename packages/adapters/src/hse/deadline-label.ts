import type { DeadlineNote } from "@better-judge/contract";

const PENALTY_WINDOW_MS = 7 * 24 * 3600 * 1000;

export const hseLateSubmission =
  (at: number): NonNullable<DeadlineNote["lateSubmission"]> =>
  (now) => {
    if (now < at) {
      return;
    }
    const until = at + PENALTY_WINDOW_MS;
    return now < until ? { factor: 0.75, until } : { factor: 0.5 };
  };
