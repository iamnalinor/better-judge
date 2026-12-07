import { type HttpRequest, providerError, type Transport } from "@better-judge/contract";

const DEFAULT_TIMEOUT_MS = 15_000;

const isAbortError = (error: unknown): boolean =>
  (error instanceof DOMException && error.name === "AbortError") ||
  (error instanceof Error && error.name === "AbortError");

const buildSafeUrl = (rawUrl: string): string => {
  const parsed = new URL(rawUrl, "http://127.0.0.1");
  return `${parsed.origin}${parsed.pathname}`;
};

const forwardRequestHeaders = (
  headers: Readonly<Record<string, string>> | undefined,
): Headers | undefined => {
  if (headers === undefined) {
    return undefined;
  }
  const out = new Headers();
  for (const [key, value] of Object.entries(headers)) {
    // Browsers strip programmatic Cookie headers; Vite's dev/preview proxy rewrites this header to Cookie.
    out.set(key.toLowerCase() === "cookie" ? "x-bj-forward-cookie" : key, value);
  }
  return out;
};

const combineSignal = (
  signal: AbortSignal | undefined,
  timeoutMs: number,
): {
  readonly signal: AbortSignal;
  readonly cleanup: () => void;
  readonly didTimeout: () => boolean;
} => {
  const controller = new AbortController();
  let isTimedOut = false;
  const timer = globalThis.setTimeout(() => {
    isTimedOut = true;
    controller.abort(new DOMException("Request timeout", "TimeoutError"));
  }, timeoutMs);
  const onParentAbort = (): void => {
    controller.abort(signal?.reason);
  };
  if (signal !== undefined) {
    if (signal.aborted) {
      controller.abort(signal.reason);
    } else {
      signal.addEventListener("abort", onParentAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    didTimeout: () => isTimedOut,
    cleanup: () => {
      globalThis.clearTimeout(timer);
      signal?.removeEventListener("abort", onParentAbort);
    },
  };
};

type TimeoutContext = {
  readonly signal: AbortSignal | undefined;
  readonly isTimedOut: boolean;
  readonly timeoutMs: number;
};

const toTransportError = (error: unknown, ctx: TimeoutContext): never => {
  if (ctx.signal?.aborted === true) {
    throw error instanceof Error ? error : new DOMException("Aborted", "AbortError");
  }
  if (ctx.isTimedOut) {
    throw providerError({ kind: "timeout", retryable: true }, error, {
      timeoutMs: ctx.timeoutMs,
    });
  }
  if (isAbortError(error)) {
    throw error;
  }
  throw providerError({ kind: "offline", retryable: true }, error);
};

const readWithTimeout = async <T>(
  reader: () => Promise<T>,
  ctx: {
    readonly signal: AbortSignal | undefined;
    readonly didTimeout: () => boolean;
    readonly timeoutMs: number;
  },
): Promise<T> => {
  try {
    return await reader();
  } catch (error) {
    return toTransportError(error, {
      signal: ctx.signal,
      isTimedOut: ctx.didTimeout(),
      timeoutMs: ctx.timeoutMs,
    });
  }
};

/** Browser fetch Transport talking to the same-origin Vite proxy `/ejudge`. */
export const createFetchTransport = (): Transport => ({
  kind: "fetch",
  send: async (req: HttpRequest, signal?: AbortSignal) => {
    const timeoutMs = req.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const combined = combineSignal(signal, timeoutMs);
    const headers = forwardRequestHeaders(req.headers);

    try {
      const response = await fetch(req.url, {
        method: req.method,
        ...(req.body !== undefined && { body: req.body }),
        ...(headers !== undefined && { headers }),
        signal: combined.signal,
        redirect: "manual",
        credentials: "omit",
      });

      const timeoutCtx = { signal, didTimeout: combined.didTimeout, timeoutMs };
      return {
        status: response.status,
        url: buildSafeUrl(response.url.length > 0 ? response.url : req.url),
        headers: response.headers,
        text: async () => await readWithTimeout(async () => await response.text(), timeoutCtx),
        bytes: async () =>
          await readWithTimeout(
            async () => new Uint8Array(await response.arrayBuffer()),
            timeoutCtx,
          ),
      };
    } catch (error) {
      return toTransportError(error, {
        signal,
        isTimedOut: combined.didTimeout(),
        timeoutMs,
      });
    } finally {
      combined.cleanup();
    }
  },
});
