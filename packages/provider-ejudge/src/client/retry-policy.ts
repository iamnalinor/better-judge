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

const BROWSER_MESSAGE = new Set([
  "Failed to fetch",
  "Load failed",
  "NetworkError when attempting to fetch resource.",
]);

function validHttpStatus(value: number | undefined): number | undefined {
  return value !== undefined && Number.isSafeInteger(value) && value >= 100 && value <= 599
    ? value
    : undefined;
}

function validTimeoutMs(value: number | undefined): number | undefined {
  return value !== undefined && Number.isSafeInteger(value) && value > 0 ? value : undefined;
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
  const httpStatus = validHttpStatus(error.httpStatus);
  const timeoutMs = validTimeoutMs(error.timeoutMs);
  const shared = {
    ...(error.code !== undefined && { code: error.code, reason: error.code }),
    ...(httpStatus !== undefined && { httpStatus }),
    ...(timeoutMs !== undefined && { timeoutMs }),
    ...(error.retryAfterMs !== undefined && { retryAfterMs: error.retryAfterMs }),
    ...(error.retryAt !== undefined && { retryAt: error.retryAt }),
    ...(error.userMessage !== undefined && { userMessage: error.userMessage }),
  };
  return providerError(
    error.kind === "submitOutcomeUnknown"
      ? { kind: error.kind, retryable: false }
      : { kind: error.kind, retryable: error.retryable },
    "transport failure",
    shared,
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
  return action === "submit-run" || action === "submit-clar";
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

const isLost = ({ kind }: ProviderError): boolean => kind === "offline" || kind === "timeout";

function failedHttpStatus({ httpStatus, requestDiagnostic }: ProviderError): number | undefined {
  const replyStatus = requestDiagnostic?.status;
  return httpStatus ?? (replyStatus !== undefined && replyStatus >= 400 ? replyStatus : undefined);
}

function lostReceipt(error: ProviderError): ProviderError {
  const httpStatus = failedHttpStatus(error);
  return providerError(
    { kind: "submitOutcomeUnknown", retryable: false },
    "missing submission receipt",
    {
      ...(httpStatus !== undefined && { httpStatus }),
      ...(error.timeoutMs !== undefined && { timeoutMs: error.timeoutMs }),
      ...(error.retryAfterMs !== undefined && { retryAfterMs: error.retryAfterMs }),
      ...(error.retryAt !== undefined && { retryAt: error.retryAt }),
      uiDiagnostic: error.uiDiagnostic ?? error.message,
      ...(error.requestDiagnostic !== undefined && {
        requestDiagnostic: error.requestDiagnostic,
      }),
    },
  );
}

function canRetry(action: string, error: ProviderError, shouldRetryRead: boolean): boolean {
  if (!isSubmission(action)) {
    return shouldRetryRead && error.retryable && isLost(error) && isReadOnlyAction(action);
  }
  if (error.code !== "before_send_timeout" && (isLost(error) || error.cause === "invalid reply")) {
    throw lostReceipt(error);
  }
  return false;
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
