import {
  formatFailureLine,
  isProviderError,
  type ProviderError,
  type ProviderErrorKind,
  redactDiagnosticSecrets,
} from "@better-judge/contract";

type ProviderDiagnostics = {
  readonly kind: ProviderErrorKind;
  readonly retryable: boolean;
  readonly message: string;
  readonly detail?: string;
};

export type SafeProviderError = ProviderDiagnostics & {
  readonly diagnostic: string;
  readonly userMessage?: string;
  readonly retryAt?: number;
};

export type SafeLogError =
  | ProviderDiagnostics
  | {
      readonly name: string;
      readonly message: string;
    };

const extractProviderDetail = (error: ProviderError): string | undefined => {
  const prefix = `${error.kind} (`;
  if (!error.message.startsWith(prefix) || !error.message.endsWith(")")) {
    return undefined;
  }
  const detail = error.message.slice(prefix.length, -1);
  return detail.length > 0 ? detail : undefined;
};

const diagnostics = (error: ProviderError): ProviderDiagnostics => {
  const detail = extractProviderDetail(error);
  return {
    kind: error.kind,
    retryable: error.retryable,
    message: error.message,
    ...(detail !== undefined && { detail }),
  };
};

const TIMEOUT_MS = /^(\d+) ms$/u;

const httpLabel = (status: number | undefined): string | undefined =>
  status === undefined ? undefined : `HTTP ${String(status)}`;

/** The status of a refused request. A successful transport is not why a judge's reply failed. */
const failureStatus = (error: ProviderError): number | undefined => {
  const status = error.requestDiagnostic?.status ?? error.httpStatus;
  return status !== undefined && status >= 400 ? status : undefined;
};

const timeoutHead = (detail = ""): string => {
  const ms = TIMEOUT_MS.exec(detail)?.[1];
  return ms === undefined ? "Timeout" : `Timeout after ${ms} ms`;
};

/** What failed, first in the line: the refused request, the wait that ran out, or what the judge or the browser said. */
const failureHead = (
  error: ProviderError,
  detail: string | undefined,
  status: number | undefined,
  diagnostic: string | undefined,
): string => {
  const http = httpLabel(status);
  if (http !== undefined) {
    return http;
  }
  if (error.kind === "timeout") {
    return timeoutHead(detail);
  }
  if (detail === undefined) {
    return diagnostic ?? error.kind;
  }
  // The label already describes the kind. Keep the judge's code and any more specific browser text.
  return diagnostic === `TypeError: ${detail}` ? diagnostic : detail;
};

const withoutRequestSuffix = ({
  uiDiagnostic,
  requestDiagnostic,
}: ProviderError): string | undefined => {
  if (uiDiagnostic === undefined || requestDiagnostic === undefined) {
    return uiDiagnostic;
  }
  const suffix = ` on ${requestDiagnostic.resource} by ${requestDiagnostic.operation}`;
  return uiDiagnostic.endsWith(suffix) ? uiDiagnostic.slice(0, -suffix.length) : uiDiagnostic;
};

const providerSummary = (error: ProviderError, detail: string | undefined): string => {
  const diagnostic = withoutRequestSuffix(error);
  const status = failureStatus(error);
  const head = failureHead(error, detail, status, diagnostic);
  const http = httpLabel(status);
  const reason = detail ?? (error.message === error.kind ? undefined : error.message);
  const seen = new Set([head]);
  if (http !== undefined) {
    seen.add(`transport ${http}`);
  }
  if (
    detail !== undefined &&
    (head === `TypeError: ${detail}` || head === `Timeout after ${detail}`)
  ) {
    seen.add(detail);
  }
  const details = [reason, diagnostic].map((part) => {
    if (part === undefined || seen.has(part)) {
      return undefined;
    }
    seen.add(part);
    return redactDiagnosticSecrets(part);
  });
  return formatProviderLine(error, head, details);
};

const formatProviderLine = (
  error: ProviderError,
  head: string,
  details: readonly (string | undefined)[],
): string => {
  const request = error.requestDiagnostic;
  const isBare = head === error.kind;
  const diagnostic = formatFailureLine({
    head: redactDiagnosticSecrets(request !== undefined && isBare ? request.resource : head),
    ...(request !== undefined && !isBare && { request: redactDiagnosticSecrets(request.resource) }),
    ...(request !== undefined && { operation: redactDiagnosticSecrets(request.operation) }),
    details,
  });
  return redactDiagnosticSecrets(diagnostic);
};

export const projectProviderError = (error: ProviderError): SafeProviderError => {
  const userMessage = error.userMessage?.trim();
  const metadata = diagnostics(error);
  return {
    ...metadata,
    diagnostic: providerSummary(error, metadata.detail),
    ...(error.retryAt !== undefined && { retryAt: error.retryAt }),
    ...(userMessage !== undefined &&
      userMessage !== "" && { userMessage: redactDiagnosticSecrets(userMessage) }),
  };
};

export const loginErrorMessage = (error: SafeProviderError | undefined): string | undefined =>
  error?.userMessage ??
  (error?.kind === "invalidCredentials" ? "Неверный логин или пароль" : undefined);

/** Projects an unknown error into a log-safe plain object without cause, stack, or raw payloads. */
export const projectErrorForLog = (error: unknown): SafeLogError => {
  if (isProviderError(error)) {
    return diagnostics(error);
  }
  if (error instanceof Error) {
    return {
      name: error.name,
      message: "Unexpected error",
    };
  }
  return {
    name: "UnknownError",
    message: "Non-error value thrown",
  };
};
