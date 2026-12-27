/**
Tracks the offset between eJudge's clock and local `performance.now()` from integer-second
`server_time` stamps. A reply with `server_time` = s (S = s * 1000) sent at `sentAt` and received
at `receivedAt` proves the server clock was in [S, S + 1000) during [sentAt, receivedAt], so
`S - receivedAt <= offset < S + 1000 - sentAt`.
*/
const DRIFT_PER_MS = 1e-4;
const DRIFT_FREE_WINDOW_MS = 10_000;

export type ServerTimeSample = {
  readonly sentAt: number;
  readonly receivedAt: number;
  readonly serverTimeMs: number;
};

export type StartWindow = {
  /** Earliest server timestamp (ms) at which the submission could have started. */
  readonly earliestStart: number;
  /** Strict upper bound (ms) on the server timestamp at which the submission started. */
  readonly latestStart: number;
};

export type ServerClock = {
  readonly observe: (sample: ServerTimeSample) => void;
  readonly startWindow: (startedAt: number) => StartWindow | undefined;
};

const driftMargin = (dtMs: number): number =>
  dtMs > DRIFT_FREE_WINDOW_MS ? dtMs * DRIFT_PER_MS : 0;

export function serverClock(): ServerClock {
  let bounds: undefined | { minOffset: number; maxOffset: number; observedAt: number };
  return {
    observe: ({ sentAt, receivedAt, serverTimeMs }) => {
      if (
        !Number.isFinite(sentAt) ||
        !Number.isFinite(receivedAt) ||
        !Number.isFinite(serverTimeMs) ||
        receivedAt < sentAt
      ) {
        return;
      }
      const minOffset = serverTimeMs - receivedAt;
      const maxOffset = serverTimeMs + 1000 - sentAt;
      if (bounds === undefined) {
        bounds = { minOffset, maxOffset, observedAt: receivedAt };
        return;
      }
      const drift = driftMargin(Math.max(0, receivedAt - bounds.observedAt));
      const nextMin = Math.max(bounds.minOffset - drift, minOffset);
      const nextMax = Math.min(bounds.maxOffset + drift, maxOffset);
      // If a server clock step or browser sleep made intervals disjoint, start from the latest reply.
      bounds =
        nextMin < nextMax
          ? { minOffset: nextMin, maxOffset: nextMax, observedAt: receivedAt }
          : { minOffset, maxOffset, observedAt: receivedAt };
    },
    startWindow: (startedAt): StartWindow | undefined => {
      if (bounds === undefined) {
        return undefined;
      }
      const drift = driftMargin(Math.abs(startedAt - bounds.observedAt));
      return {
        earliestStart: startedAt + bounds.minOffset - drift,
        latestStart: startedAt + bounds.maxOffset + drift,
      };
    },
  };
}
