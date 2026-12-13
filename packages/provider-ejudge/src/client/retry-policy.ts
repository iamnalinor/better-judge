import {
  diagnosticErrorText,
  isProviderError,
  providerError,
  type ProviderError,
} from "@better-judge/contract";

export function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted === true) {
    throw new DOMException("Request aborted", "AbortError");
  }
}

const TRANSPORT_DETAIL = /^(?:curl_[1-9]\d{0,2}|[1-9]\d{0,5} ms)$/u;
const BROWSER_MESSAGE = new Set([
  "Failed to fetch",
  "Load failed",
  "NetworkError when attempting to fetch resource.",
]);

function safeTransportReason(error: ProviderError): string | undefined {
  const { httpStatus, kind, message } = error;
  if (
    httpStatus !== undefined &&
    Number.isSafeInteger(httpStatus) &&
    httpStatus >= 100 &&
    httpStatus <= 599
  ) {
    return `transport HTTP ${String(httpStatus)}`;
  }
  const detail = message.slice(kind.length + 2, -1);
  return message === `${kind} (${detail})` && TRANSPORT_DETAIL.test(detail) ? detail : undefined;
}

function browserTransportDetail(error: unknown): undefined | { readonly reason: string } {
  return error instanceof TypeError && BROWSER_MESSAGE.has(error.message)
    ? { reason: error.message }
    : undefined;
}

function withTransportDiagnostic(failure: ProviderError, diagnostic: string | undefined) {
  return diagnostic === undefined ? failure : Object.assign(failure, { uiDiagnostic: diagnostic });
}

function transportProviderFailure(error: ProviderError): ProviderError {
  const reason = safeTransportReason(error);
  if (error.kind === "submitOutcomeUnknown") {
    return providerError({ kind: error.kind, retryable: false }, "transport failure");
  }
  return providerError(
    { kind: error.kind, retryable: error.retryable },
    "transport failure",
    reason === undefined ? undefined : { reason },
  );
}

function transportDiagnostic(error: unknown): string | undefined {
  if (!isProviderError(error)) {
    return diagnosticErrorText(error);
  }
  return (
    error.uiDiagnostic ??
    (error.cause instanceof Error ? diagnosticErrorText(error.cause) : undefined)
  );
}

function transportFailure(error: unknown): ProviderError {
  if (error instanceof Error && error.name === "AbortError") {
    throw new DOMException("Request aborted", "AbortError");
  }
  if (isProviderError(error)) {
    return transportProviderFailure(error);
  }
  const kind = error instanceof Error && error.name === "TimeoutError" ? "timeout" : "offline";
  return providerError(
    { kind, retryable: true },
    "transport failure",
    browserTransportDetail(error),
  );
}

export async function transportOperation<T>(
  read: () => Promise<T>,
  shouldExposeDiagnostic: boolean,
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    const failure = transportFailure(error);
    const diagnostic = shouldExposeDiagnostic ? transportDiagnostic(error) : undefined;
    throw withTransportDiagnostic(failure, diagnostic);
  }
}

export function isSubmission(action: string): boolean {
  return action === "submit-run";
}

// Only explicitly known reads may reuse a connection or be retried after a lost response.
const READS = new Set([
  "contest-info-json",
  "contest-status-json",
  "contests-page",
  "download-run",
  "get-file",
  "list-runs-json",
  "main-page",
  "problem-statement-json",
  "problem-status-json",
  "run-messages-json",
  "run-status-json",
  "run-test-json",
  "standings",
  "user-contests-json",
  "view-clar",
  "view-clars",
]);
export const isReadOnlyAction = (action: string): boolean => READS.has(action);

const OPENS_SESSION = new Set(["login-json", "enter-contest-json"]);

function canRetry(action: string, error: ProviderError, shouldRetryRead: boolean): boolean {
  const isLost = error.kind === "offline" || error.kind === "timeout";
  if (isSubmission(action)) {
    if (isLost || error.cause === "invalid reply") {
      const failure = providerError(
        { kind: "submitOutcomeUnknown", retryable: false },
        "missing submission receipt",
      );
      throw Object.assign(failure, {
        uiDiagnostic: error.uiDiagnostic ?? error.message,
        ...(error.requestDiagnostic !== undefined && {
          requestDiagnostic: error.requestDiagnostic,
        }),
      });
    }
    return false;
  }
  return shouldRetryRead && error.retryable && isLost && isReadOnlyAction(action);
}

export async function execute<T>(
  {
    action,
    signal,
    shouldRetryRead = true,
  }: {
    action: string;
    signal: AbortSignal | undefined;
    shouldRetryRead: boolean | undefined;
  },
  send: () => Promise<T>,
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
      if (attempt !== 0 || !isProviderError(error) || !canRetry(action, error, shouldRetryRead)) {
        throw error;
      }
    }
  }
}
