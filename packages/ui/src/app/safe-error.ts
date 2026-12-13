import {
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

const failureReason = (error: ProviderError, detail: string | undefined): string | undefined => {
  if (detail === undefined) {
    return error.message === error.kind ? undefined : error.message;
  }
  if (error.uiDiagnostic?.endsWith(`: ${detail}`) === true) {
    return undefined;
  }
  return error.requestDiagnostic === undefined ? `${error.kind}: ${detail}` : detail;
};

const diagnosticStatus = (error: ProviderError): string | undefined => {
  const status = error.requestDiagnostic?.status ?? error.httpStatus;
  return status === undefined ? undefined : `HTTP ${status}`;
};

const retryAfterHint = (
  status: string | undefined,
  delay: number | undefined,
): string | undefined => {
  if (status !== "HTTP 429" || delay === undefined || !Number.isSafeInteger(delay) || delay < 0) {
    return undefined;
  }
  return delay === 0
    ? "Можно повторить сейчас"
    : `Можно повторить через ${Math.ceil(delay / 1000)} с`;
};

const providerSummary = (error: ProviderError, detail: string | undefined): string => {
  const request = error.requestDiagnostic;
  const http = diagnosticStatus(error);
  const reason = failureReason(error, detail);
  const diagnostic = [
    request?.operation,
    request?.resource,
    http,
    reason === http || reason === `transport ${http ?? ""}` ? undefined : reason,
    error.uiDiagnostic === reason ? undefined : error.uiDiagnostic,
    retryAfterHint(http, error.retryAfterMs),
  ]
    .filter(Boolean)
    .join(" · ");
  return redactDiagnosticSecrets(diagnostic === "" ? error.kind : diagnostic);
};

export const projectProviderError = (error: ProviderError): SafeProviderError => {
  const userMessage = error.userMessage?.trim();
  const metadata = diagnostics(error);
  return {
    ...metadata,
    diagnostic: providerSummary(error, metadata.detail),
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
