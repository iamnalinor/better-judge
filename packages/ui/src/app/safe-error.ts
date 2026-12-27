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
): string => {
  const http = httpLabel(status);
  if (http !== undefined) {
    return http;
  }
  if (error.kind === "timeout") {
    return timeoutHead(detail);
  }
  if (detail === undefined) {
    return error.uiDiagnostic ?? error.kind;
  }
  // The label already describes the kind. Keep the judge's code and any more specific browser text.
  const { uiDiagnostic } = error;
  return uiDiagnostic?.endsWith(detail) === true ? uiDiagnostic : detail;
};

/** The head of the line says a part that repeats it, ends with it, or restates its status. */
const isSaidByHead = (
  head: string,
  restatedStatus: readonly string[],
  part: string | undefined,
): boolean =>
  part === undefined || part === head || restatedStatus.includes(part) || head.endsWith(part);

/** The judge's code and the browser's text, without what the head of the line already says. */
const failureDetails = (
  error: ProviderError,
  parts: {
    readonly head: string;
    readonly reason: string | undefined;
    readonly restated: readonly string[];
  },
): readonly (string | undefined)[] => {
  const { uiDiagnostic } = error;
  const isSaid = (part: string | undefined): boolean =>
    isSaidByHead(parts.head, parts.restated, part);
  return [
    isSaid(parts.reason) ? undefined : parts.reason,
    isSaid(uiDiagnostic) || uiDiagnostic === parts.reason ? undefined : uiDiagnostic,
  ];
};

const hasRequestSuffix = (
  text: string | undefined,
  request: ProviderError["requestDiagnostic"],
): text is string =>
  text !== undefined &&
  request !== undefined &&
  text.endsWith(` on ${request.resource} by ${request.operation}`);

const providerSummary = (error: ProviderError, detail: string | undefined): string => {
  const request = error.requestDiagnostic;
  if (hasRequestSuffix(error.uiDiagnostic, request)) {
    return redactDiagnosticSecrets(error.uiDiagnostic);
  }
  const status = failureStatus(error);
  const head = failureHead(error, detail, status);
  const http = httpLabel(status);
  const details = failureDetails(error, {
    head,
    reason: detail ?? (error.message === error.kind ? undefined : error.message),
    // The provider spells a transport's refusal `transport HTTP 503` in its own code.
    restated: http === undefined ? [] : [http, `transport ${http}`],
  }).map((part) => (part === undefined ? undefined : redactDiagnosticSecrets(part)));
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
