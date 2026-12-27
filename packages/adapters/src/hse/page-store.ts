import { isProviderError } from "@better-judge/contract";

import { awaitWithSignal } from "./await-with-signal.ts";

const HOUR = 3_600_000;
const MINUTE = 60_000;

export const serverLimit = (error: unknown, now: number): number =>
  isProviderError(error) ? Math.max(error.retryAt ?? 0, now + (error.retryAfterMs ?? 0)) : 0;

type Snapshot<T> = {
  readonly value?: T;
  readonly error?: Error | undefined;
  readonly confirmedAt?: number;
  readonly nextAttemptAt: number;
  readonly version: number;
  readonly publishedVersion: number;
};

export type PageStore<T> = {
  readonly read: (signal?: AbortSignal, isManual?: boolean) => Promise<Snapshot<T>>;
  readonly snapshot: () => Snapshot<T>;
  readonly isExpired: () => boolean;
};

type Publication<T> = { readonly value: T; readonly incomplete?: Error };

/** A single request and retry clock per public resource, independent of its readers' lifetimes. */
export function pageStore<T>(
  request: (previous: T | undefined) => Promise<Publication<T>>,
  notify: () => void,
  fallback?: T,
): PageStore<T> {
  let snapshot: Snapshot<T> = { nextAttemptAt: Infinity, version: 0, publishedVersion: 0 };
  let pending: Promise<Snapshot<T>> | undefined;
  let delay = MINUTE;
  let retryAt = 0;

  const settle = async (): Promise<Snapshot<T>> => {
    // The fallback stays private until the first request settles.
    const previous = snapshot.version === 0 ? fallback : snapshot.value;
    let result: Publication<T> | { error: Error };
    try {
      result = await request(previous);
    } catch (error) {
      result = { error: error instanceof Error ? error : new Error("Page request failed") };
    }
    const now = Date.now();
    const error = "error" in result ? result.error : result.incomplete;
    retryAt = serverLimit(error, now);
    snapshot = {
      ...snapshot,
      ...(previous !== undefined && { value: previous }),
      ...("value" in result && { value: result.value, confirmedAt: now }),
      error,
      version: snapshot.version + 1,
      publishedVersion: "value" in result ? snapshot.version + 1 : snapshot.publishedVersion,
      nextAttemptAt: Math.max(now + (error === undefined ? HOUR : delay), retryAt),
    };
    delay = error === undefined ? MINUTE : Math.min(delay * 2, HOUR);
    pending = undefined;
    notify();
    return snapshot;
  };
  const isExpired = () => Date.now() >= snapshot.nextAttemptAt;
  const canRetry = () => snapshot.error !== undefined && Date.now() >= retryAt;
  const read = async (signal?: AbortSignal, isManual = false): Promise<Snapshot<T>> => {
    signal?.throwIfAborted();
    const shouldRetry = isManual && canRetry();
    if (!shouldRetry && pending === undefined && snapshot.version > 0 && !isExpired()) {
      return snapshot;
    }
    pending ??= settle();
    return await (signal === undefined ? pending : awaitWithSignal(pending, signal));
  };
  return { read, isExpired, snapshot: () => snapshot };
}
