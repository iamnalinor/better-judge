import type { Client } from "../client/ejudge-client.ts";

import { checkAborted } from "../client/retry-policy.ts";

/** Pauses before each look at the list. A server can finish a submission after the connection drops. */
const PAUSES_MS: readonly number[] = [0, 1000, 2000];
const TIME_LIMIT_MS = 10_000;
const MAX_REQUESTS = 10;
const BUDGET_EXHAUSTED = new Error("recovery budget exhausted");

async function pause(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) {
    return;
  }
  const { promise, resolve } = Promise.withResolvers<undefined>();
  const finish = () => {
    resolve(undefined);
  };
  const timer = setTimeout(finish, ms);
  signal.addEventListener("abort", finish, { once: true });
  await promise;
  clearTimeout(timer);
  signal.removeEventListener("abort", finish);
}

/** Counts requests across the whole search and leaves repeating a failed read to its own schedule. */
export function limited(api: Client): Client {
  let left = MAX_REQUESTS;
  const spend = () => {
    if (left === 0) {
      throw BUDGET_EXHAUSTED;
    }
    left--;
  };
  return {
    clock: api.clock,
    read: async (call, consume, signal) => {
      spend();
      return await api.read({ ...call, shouldRetryRead: false }, consume, signal);
    },
    json: async (call, parse, signal) => {
      spend();
      return await api.json({ ...call, shouldRetryRead: false }, parse, signal);
    },
  };
}

function searchLimits(
  signal: AbortSignal | undefined,
  timeLimitMs: number,
): {
  readonly active: AbortSignal;
  readonly deadlineAt: number;
} {
  const deadline = AbortSignal.timeout(timeLimitMs);
  return {
    active: signal === undefined ? deadline : AbortSignal.any([signal, deadline]),
    deadlineAt: performance.now() + timeLimitMs,
  };
}

/** Waits before the next look and tells whether there is still time for it. */
async function hasTimeForLook(
  {
    pauseMs,
    retryAt,
    deadlineAt,
  }: { pauseMs: number; retryAt: number | undefined; deadlineAt: number },
  signal: AbortSignal,
): Promise<boolean> {
  const waitMs = Math.max(pauseMs, retryAt === undefined ? 0 : retryAt - Date.now());
  if (waitMs > 0 && waitMs >= deadlineAt - performance.now()) {
    return false;
  }
  await pause(waitMs, signal);
  return !signal.aborted;
}

/** Receipt recovery never replays the write. All attempts share one time and request budget. */
export async function search<T>(
  initial: T,
  {
    attempt,
    isSettled,
    nextRead,
    pausesMs = PAUSES_MS,
    timeLimitMs = TIME_LIMIT_MS,
  }: {
    readonly attempt: (signal: AbortSignal) => Promise<T>;
    readonly isSettled: (step: T) => boolean;
    readonly nextRead: (step: T) => number | undefined;
    /** Pauses before each look. */
    readonly pausesMs?: readonly number[];
    readonly timeLimitMs?: number;
  },
  signal?: AbortSignal,
): Promise<T> {
  const { active, deadlineAt } = searchLimits(signal, timeLimitMs);
  let last = initial;
  for (const pauseMs of pausesMs) {
    const hasTime = await hasTimeForLook({ pauseMs, retryAt: nextRead(last), deadlineAt }, active);
    checkAborted(signal);
    if (!hasTime) {
      break;
    }
    last = await attempt(active);
    checkAborted(signal);
    if (isSettled(last)) {
      break;
    }
  }
  return last;
}
