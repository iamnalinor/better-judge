import { isProviderError, providerError, type ProviderError } from "@better-judge/contract";

export function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted === true) {
    throw new DOMException("Request aborted", "AbortError");
  }
}

function transportFailure(error: unknown): never {
  if (error instanceof Error && error.name === "AbortError") {
    throw new DOMException("Request aborted", "AbortError");
  }
  if (isProviderError(error)) {
    if (error.kind === "submitOutcomeUnknown") {
      throw providerError({ kind: error.kind, retryable: false }, "transport failure");
    }
    throw providerError({ kind: error.kind, retryable: error.retryable }, "transport failure");
  }
  const kind = error instanceof Error && error.name === "TimeoutError" ? "timeout" : "offline";
  throw providerError({ kind, retryable: true }, "transport failure");
}

export async function transportOperation<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    return transportFailure(error);
  }
}

export function isSubmission(action: string): boolean {
  return action === "submit-run" || action === "submit-run-input";
}

const OPENS_SESSION = new Set(["login-json", "enter-contest-json"]);

function canRetry(action: string, error: ProviderError): boolean {
  const isLost = error.kind === "offline" || error.kind === "timeout";
  if (isSubmission(action)) {
    if (isLost || error.cause === "invalid reply") {
      throw providerError(
        { kind: "submitOutcomeUnknown", retryable: false },
        "missing submission receipt",
      );
    }
    return false;
  }
  return (
    error.retryable && isLost && !OPENS_SESSION.has(action) && !["logout", "probe"].includes(action)
  );
}

export async function execute<T>(
  action: string,
  send: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    checkAborted(signal);
    try {
      const value = await send();
      // A decoded login owns a server session. Let openSession dispose of it on cancellation.
      if (!OPENS_SESSION.has(action)) {
        checkAborted(signal);
      }
      return value;
    } catch (error) {
      checkAborted(signal);
      if (attempt !== 0 || !isProviderError(error) || !canRetry(action, error)) {
        throw error;
      }
    }
  }
}
