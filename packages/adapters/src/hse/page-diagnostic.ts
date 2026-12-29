import {
  type FailureDetail,
  isProviderError,
  type Logger,
  type ProviderError,
  providerError,
  redactDiagnosticSecrets,
  redactNotice,
} from "@better-judge/contract";

export type ErrorDescription = {
  /** Safe for logs: a known code or a numeric detail. */
  readonly code: string;
  /** Shown to the user and copied by them. Credentials must already be redacted. */
  readonly detail: string;
};

/** Hosts whose transport keeps diagnostics outside `ProviderError` supply their own description. */
export type DescribeError = (error: unknown) => ErrorDescription;

export type AdapterLogger = Pick<Logger, "warn">;

export type Reporting = { readonly describeError: DescribeError; readonly logger: AdapterLogger };

const UNKNOWN_CODE = "No safe diagnostic details available";
const BROWSER_MESSAGE = new Set([
  "Failed to fetch",
  "Load failed",
  "NetworkError when attempting to fetch resource.",
]);
/** Codes of `@better-judge/transport-ext` and the relay. Any other code stays on this device. */
const TRANSPORT_CODES = new Set([
  "before_send_timeout",
  "connection_rule",
  "host_permission",
  "host_permission_check_failed",
  "insecure_url",
  "invalid_timeout",
  "invalid_url",
  "redirect",
  "transport_error",
]);

const browserCode = (error: unknown): string => {
  if (error instanceof DOMException && error.name === "AbortError") {
    return "AbortError: request aborted";
  }
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return "TimeoutError: request timed out";
  }
  return error instanceof TypeError && BROWSER_MESSAGE.has(error.message)
    ? error.message
    : UNKNOWN_CODE;
};

/** The message of a provider error can hold free text, so the code is built from checked fields only. */
const providerCode = ({ code, httpStatus, kind, timeoutMs }: ProviderError): string => {
  if (Number.isSafeInteger(httpStatus)) {
    return `${kind} (HTTP ${String(httpStatus)})`;
  }
  if (Number.isFinite(timeoutMs)) {
    return `${kind} (${String(timeoutMs)} ms)`;
  }
  return code !== undefined && TRANSPORT_CODES.has(code) ? `${kind} (${code})` : kind;
};

const reportedText = (error: unknown): string => {
  if (typeof error === "string") {
    return error;
  }
  if (isProviderError(error) && error.uiDiagnostic !== undefined && error.uiDiagnostic !== "") {
    return error.uiDiagnostic;
  }
  return error instanceof Error ? error.message : "";
};

export const describeTransportError: DescribeError = (error) => {
  const code = isProviderError(error) ? providerCode(error) : browserCode(error);
  const detail = redactDiagnosticSecrets(reportedText(error)).trim();
  return { code, detail: detail === "" ? code : detail };
};

/** A code from the host goes to logs, so it may not look like a query, an address or a credential. */
const loggedCode = (code: string): string =>
  /^[\w ().:/·-]{1,120}$/u.test(code) &&
  !code.includes("://") &&
  redactDiagnosticSecrets(code) === code
    ? code
    : UNKNOWN_CODE;

const isAmount = (value: number | undefined): value is number =>
  value !== undefined && Number.isFinite(value) && value >= 0;

/** What the screen needs besides the text: the provider's copy and the moment of the next attempt. */
const sourceDetail = (error: unknown): FailureDetail => {
  if (!isProviderError(error)) {
    return {};
  }
  const { httpStatus, retryAfterMs, retryAt, timeoutMs, notice } = error;
  return {
    ...(isAmount(httpStatus) && { httpStatus }),
    ...(isAmount(timeoutMs) && { timeoutMs }),
    ...(isAmount(retryAfterMs) && { retryAfterMs }),
    ...(isAmount(retryAt) && { retryAt }),
    ...(notice !== undefined && { notice: redactNotice(notice, redactDiagnosticSecrets) }),
  };
};

export type PageFailure = Parameters<typeof providerError>[0];
export type PageRequest = {
  readonly cause: string;
  readonly operation: string;
  readonly url: string;
};

/** Wraps a request that brought no response. The original error stays out of `cause`: it can repeat request data. */
export const hseTransportError = (
  failure: PageFailure,
  { cause, operation, url }: PageRequest,
  { describeError, error }: { readonly describeError: DescribeError; readonly error: unknown },
): ProviderError => {
  const { code, detail } = describeError(error);
  const suffix = ` on ${url} by ${operation}`;
  // The separate pass keeps the request: redacting a raw header takes the rest of its line.
  const text = redactDiagnosticSecrets(detail).trim();
  const reason = loggedCode(code);
  return providerError(failure, cause, {
    ...sourceDetail(error),
    reason: `${reason}${suffix}`,
    uiDiagnostic: `${text === "" ? reason : text.replace(suffix, "")}${suffix}`,
    requestDiagnostic: { source: "publication", resource: url, operation },
  });
};
