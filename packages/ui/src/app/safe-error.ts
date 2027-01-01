import {
  type AssetIssue,
  formatFailureLine,
  isProviderError,
  type ProviderError,
  type ProviderErrorKind,
  type ProviderNotice,
  redactDiagnosticSecrets,
  redactNotice,
} from "@better-judge/contract";

import { type Messages, ru } from "../i18n/messages.ts";

type ProviderDiagnostics = {
  readonly kind: ProviderErrorKind;
  readonly retryable: boolean;
  readonly message: string;
  readonly detail?: string;
};

export type SafeProviderError = ProviderDiagnostics & {
  readonly diagnostic: string;
  readonly notice?: ProviderNotice;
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
  diagnostic: string | undefined,
): string => {
  const http = httpLabel(failureStatus(error));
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

const INTERNAL_ERROR_CODES = new Set(["host_permission", "host_permission_check_failed"]);

const cleanDiagnosticText = (value: string | undefined): string | undefined => {
  if (value === undefined) {
    return undefined;
  }
  const clean = redactDiagnosticSecrets(value).trim();
  return clean === "" ? undefined : clean;
};

const withoutRequestSuffix = ({
  uiDiagnostic,
  requestDiagnostic,
}: ProviderError): string | undefined => {
  if (uiDiagnostic === undefined) {
    return undefined;
  }
  const trimmed =
    requestDiagnostic !== undefined &&
    uiDiagnostic.endsWith(` on ${requestDiagnostic.resource} by ${requestDiagnostic.operation}`)
      ? uiDiagnostic.slice(
          0,
          -` on ${requestDiagnostic.resource} by ${requestDiagnostic.operation}`.length,
        )
      : uiDiagnostic;
  return cleanDiagnosticText(trimmed);
};

const judgeCode = (error: ProviderError): string | undefined =>
  error.code === undefined || INTERNAL_ERROR_CODES.has(error.code)
    ? undefined
    : cleanDiagnosticText(error.code);

const providerSummary = (error: ProviderError, detail: string | undefined): string => {
  const diagnostic = withoutRequestSuffix(error);
  const head = failureHead(error, detail, diagnostic);
  const cleanHead = cleanDiagnosticText(head);
  const http = httpLabel(failureStatus(error));
  const reason = detail ?? (error.message === error.kind ? undefined : error.message);
  const seen = new Set([head, ...(cleanHead === undefined ? [] : [cleanHead])]);
  if (http !== undefined) {
    seen.add(`transport ${http}`);
  }
  if (
    detail !== undefined &&
    (head === `TypeError: ${detail}` || head === `Timeout after ${detail}`)
  ) {
    seen.add(detail);
  }
  const details = [judgeCode(error), reason, diagnostic].map((part) => {
    const clean = cleanDiagnosticText(part);
    if (clean === undefined || seen.has(clean)) {
      return;
    }
    seen.add(clean);
    return clean;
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
  const { notice } = error;
  const metadata = diagnostics(error);
  return {
    ...metadata,
    diagnostic: providerSummary(error, metadata.detail),
    ...(error.retryAt !== undefined && { retryAt: error.retryAt }),
    ...(notice !== undefined && { notice: redactNotice(notice, redactDiagnosticSecrets) }),
  };
};

export const localizeDiagnostic = (text: string, m: Messages): string =>
  text.replaceAll(ru.redacted, () => m.redacted);

const assetNoticeText = (file: string, issue: AssetIssue, m: Messages): string => {
  if (issue.key === "assetHttp") {
    return m.assetHttp(file, issue.status);
  }
  if (issue.key === "assetRead" || issue.key === "assetSize") {
    return `"${file}" — ${m[issue.key](issue.status)}`;
  }
  const detail = issue.key === "assetMissing" ? m.assetMissing(issue.files) : m[issue.key];
  return `"${file}" — ${detail}`;
};

const noticeText = (notice: ProviderNotice, m: Messages): string => {
  if (notice === "questionServerError") {
    return m.serverError + m.rejectedQuestion;
  }
  if (typeof notice === "string") {
    return m[notice];
  }
  if (notice.key !== "asset") {
    return m[notice.key](notice.host);
  }
  return assetNoticeText(notice.file, notice.issue, m);
};

export const formatNotice = (notice: ProviderNotice, m: Messages = ru): string =>
  localizeDiagnostic(noticeText(notice, m), m);

export const loginErrorMessage = (
  error: SafeProviderError | undefined,
  m: Messages = ru,
): string | undefined => {
  if (error?.notice !== undefined) {
    return formatNotice(error.notice, m);
  }
  return error?.kind === "invalidCredentials" ? m.incorrect : undefined;
};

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
