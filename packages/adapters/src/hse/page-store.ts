import { isProviderError } from "@better-judge/contract";

import { awaitWithSignal } from "./await-with-signal.ts";

const HOUR = 3_600_000;
const MINUTE = 60_000;

type Snapshot<T> = {
  readonly value?: T;
  readonly error?: unknown;
  readonly confirmedAt?: number;
  readonly nextAttemptAt: number;
  readonly version: number;
};

type Publication<T> = { readonly value: T; readonly incomplete?: unknown };

/** A single request and retry clock per public resource, independent of its readers' lifetimes. */
export function pageStore<T>(
  request: (previous: T | undefined) => Promise<Publication<T>>,
  notify: () => void,
) {
  let snapshot: Snapshot<T> = { nextAttemptAt: Infinity, version: 0 };
  let pending: Promise<Snapshot<T>> | undefined;
  let delay = MINUTE;
  let retryAt = 0;

  const settle = async (): Promise<Snapshot<T>> => {
    const result = await request(snapshot.value).catch((error: unknown) => ({ error }));
    const now = Date.now();
    const error = "error" in result ? result.error : result.incomplete;
    retryAt = isProviderError(error)
      ? Math.max(error.retryAt ?? 0, now + (error.retryAfterMs ?? 0))
      : 0;
    snapshot = {
      ...snapshot,
      ...("value" in result && { value: result.value, confirmedAt: now }),
      error,
      version: snapshot.version + 1,
      nextAttemptAt: Math.max(now + (error === undefined ? HOUR : delay), retryAt),
    };
    delay = error === undefined ? MINUTE : Math.min(delay * 2, HOUR);
    pending = undefined;
    notify();
    return snapshot;
  };
  const isExpired = () => Date.now() >= snapshot.nextAttemptAt;
  const read = async (signal?: AbortSignal, manual = false): Promise<Snapshot<T>> => {
    signal?.throwIfAborted();
    const canRetry = manual && snapshot.error !== undefined && Date.now() >= retryAt;
    if (pending === undefined && snapshot.version > 0 && !isExpired() && !canRetry) {
      return snapshot;
    }
    pending ??= settle();
    return await (signal === undefined ? pending : awaitWithSignal(pending, signal));
  };
  return { read, isExpired, snapshot: () => snapshot };
}
