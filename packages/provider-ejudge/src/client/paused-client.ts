import { isProviderError, type ProviderError, providerError } from "@better-judge/contract";

import type { Call, Client } from "./ejudge-client.ts";

import { checkAborted, isReadOnlyAction, isSubmission } from "./retry-policy.ts";

const LIMIT_WITHOUT_HEADER_MS = 60_000;

/** The interface needs a moment even when the judge names none. */
const withRetryAt = (error: ProviderError): ProviderError =>
  error.kind === "rateLimited" && error.retryAt === undefined
    ? Object.assign(error, {
        retryAt: Date.now() + (error.retryAfterMs ?? LIMIT_WITHOUT_HEADER_MS),
        retryAfterMs: error.retryAfterMs ?? LIMIT_WITHOUT_HEADER_MS,
      })
    : error;

const isLostRead = (call: Call, error: unknown): boolean =>
  call.shouldRetryRead !== false &&
  isReadOnlyAction(call.action) &&
  isProviderError(error) &&
  error.retryable &&
  (error.kind === "offline" || error.kind === "timeout");

/**
Remembers a pause that the judge asked for in any answer and sends nothing until it is over. The
first check of a page hides its errors, so the callers cannot keep the pause themselves. Read-only
retries go through the same check so an in-flight retry never bypasses a pause learned meanwhile.
*/
export function pausedClient(api: Client): Client {
  let limit: ProviderError | undefined;
  const runOnce = async <T>(send: () => Promise<T>): Promise<T> => {
    const { retryAt = 0 } = limit ?? {};
    const retryAfterMs = retryAt - Date.now();
    if (retryAfterMs > 0) {
      const kind = { kind: "rateLimited", retryable: true } as const;
      throw Object.assign(providerError(kind, "waiting for the judge", limit), { retryAfterMs });
    }
    try {
      return await send();
    } catch (error) {
      if (isProviderError(error) && (withRetryAt(error).retryAt ?? 0) > (limit?.retryAt ?? 0)) {
        limit = error;
      }
      throw error;
    }
  };

  const run = async <T>(
    call: Call,
    signal: AbortSignal | undefined,
    send: (inner: Call) => Promise<T>,
  ): Promise<T> => {
    const inner: Call = { ...call, shouldRetryRead: false };
    for (let attempt = 0; ; attempt++) {
      checkAborted(signal);
      try {
        return await runOnce(async () => await send(inner));
      } catch (error) {
        if (isSubmission(call.action)) {
          throw error;
        }
        checkAborted(signal);
        if (attempt !== 0 || !isLostRead(call, error)) {
          throw error;
        }
      }
    }
  };
  return {
    clock: api.clock,
    read: async (call, consume, signal) =>
      await run(call, signal, async (inner) => await api.read(inner, consume, signal)),
    json: async (call, parse, signal) =>
      await run(call, signal, async (inner) => await api.json(inner, parse, signal)),
  };
}
