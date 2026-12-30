import { type QueryClient, skipToken, useQuery } from "@tanstack/react-query";

import { isProviderError, type ProviderError } from "@better-judge/contract";

import { waitForRetry } from "./wait-for-retry.ts";

type Scope = { readonly client: QueryClient; readonly key: readonly string[] };

const limitKey = (key: readonly string[]): readonly string[] => [...key, "retryAt"];

type Limit = { readonly retryAt: number; readonly error: ProviderError };

const NO_LIMIT = { retryAt: 0, error: undefined } as const;

/** Until this moment the judge asked not to send requests about questions. */
export const clarsRetryAt = ({ client, key }: Scope): number =>
  client.getQueryData<Limit>(limitKey(key))?.retryAt ?? 0;

export const useClarsLimit = (key: readonly string[]): Limit | typeof NO_LIMIT =>
  useQuery<Limit>({ queryKey: limitKey(key), queryFn: skipToken, gcTime: Infinity }).data ??
  NO_LIMIT;

/** A throttle from a message or receipt lookup also applies to the next automatic list refresh. */
export const noteClarsLimit = ({ client, key }: Scope, error: unknown): void => {
  if (!isProviderError(error)) {
    return;
  }
  const delay = error.retryAfterMs ?? (error.kind === "rateLimited" ? 60_000 : 0);
  const retryAt = error.retryAt ?? Date.now() + delay;
  if (retryAt > Date.now()) {
    client.setQueryData<Limit>(limitKey(key), (old) =>
      old !== undefined && old.retryAt >= retryAt ? old : { retryAt, error },
    );
  }
};

export const readAfterLimit = async <T>(
  scope: Scope,
  signal: AbortSignal,
  read: () => Promise<T>,
): Promise<T> => {
  const remaining = () => clarsRetryAt(scope) - Date.now();
  while (remaining() > 0) {
    await waitForRetry(remaining(), signal);
  }
  signal.throwIfAborted();
  try {
    return await read();
  } catch (error) {
    noteClarsLimit(scope, error);
    throw error;
  }
};
