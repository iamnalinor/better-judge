const ERROR_KINDS = [
  "offline",
  "timeout",
  "sessionExpired",
  "invalidCredentials",
  "accountUnavailable",
  "forbidden",
  "notFound",
  "contestNotRunning",
  "rateLimited",
  "protocol",
  "submitOutcomeUnknown",
] as const;

export type ProviderErrorKind = (typeof ERROR_KINDS)[number];

type Failure =
  | { readonly kind: "submitOutcomeUnknown"; readonly retryable: false }
  | {
      readonly kind: Exclude<ProviderErrorKind, "submitOutcomeUnknown">;
      readonly retryable: boolean;
    };

type RequestDiagnostic = {
  readonly operation: string;
  readonly resource: string;
  readonly status?: number;
};

/** UI actions use kind/retryable. Providers may supply trusted display copy separately from diagnostics. */
export type ProviderError = Error & {
  readonly userMessage?: string;
  readonly uiDiagnostic?: string;
  readonly requestDiagnostic?: RequestDiagnostic;
  readonly retryAfterMs?: number;
  readonly httpStatus?: number;
  readonly kind: ProviderErrorKind;
  readonly retryable: boolean;
};

/** A rejection reason is a short machine-readable code supplied by the judge and must exclude request data. */
type FailureDetail = (
  | { readonly httpStatus: number }
  | { readonly reason?: string }
  | { readonly timeoutMs: number }
) & {
  readonly userMessage?: string;
  readonly uiDiagnostic?: string;
  readonly requestDiagnostic?: RequestDiagnostic;
};

const failureMessage = (kind: ProviderErrorKind, detail?: FailureDetail): string => {
  if (detail === undefined) {
    return kind;
  }
  if ("httpStatus" in detail) {
    return `${kind} (HTTP ${detail.httpStatus})`;
  }
  if ("timeoutMs" in detail) {
    return `${kind} (${detail.timeoutMs} ms)`;
  }
  return detail.reason === undefined ? kind : `${kind} (${detail.reason})`;
};

/** Only numeric details and safe judge codes belong in the message. Keep raw transport text in cause. */
export const providerError = (
  { kind, retryable }: Failure,
  cause: unknown,
  detail?: FailureDetail,
): ProviderError =>
  Object.assign(new Error(failureMessage(kind, detail), { cause }), {
    kind,
    retryable,
    ...(detail?.userMessage !== undefined && { userMessage: detail.userMessage }),
    ...(detail?.requestDiagnostic !== undefined && { requestDiagnostic: detail.requestDiagnostic }),
    ...(detail?.uiDiagnostic !== undefined && {
      uiDiagnostic: redactDiagnosticSecrets(detail.uiDiagnostic),
    }),
  });

const isErrorKind = (value: unknown): value is ProviderErrorKind =>
  ERROR_KINDS.some((kind) => kind === value);

export const isProviderError = (error: unknown): error is ProviderError =>
  error instanceof Error &&
  "kind" in error &&
  isErrorKind(error.kind) &&
  (!("userMessage" in error) || typeof error.userMessage === "string") &&
  "cause" in error &&
  "retryable" in error &&
  typeof error.retryable === "boolean" &&
  (error.kind !== "submitOutcomeUnknown" || !error.retryable);

const QUOTED_VALUE = /"(?:[^"\\\r\n]|\\[^\r\n])*"|'(?:[^'\\\r\n]|\\[^\r\n])*'/u.source;
const HEADER_LABEL =
  /(\b(?:proxy-authorization|authorization|set-cookie|cookie)["']?[ \t]*:[ \t]*)/u.source;
const URL_CREDENTIALS = /(\bhttps?:\/\/)[^\s/@]+@/giu;
const CREDENTIAL_LABEL = /password|passwd|secret|sid|ejsid/u.source;
const SECRET_LABEL = String.raw`(\b(?:${CREDENTIAL_LABEL}|(?:access[-_]|refresh[-_])?token)["']?[ \t]*[=:][ \t]*)`;
const STDERR_SECRET_LABEL = String.raw`(\b(?:${CREDENTIAL_LABEL}|(?:access|refresh|api|auth|csrf|id)[-_]token)["']?[ \t]*[=:][ \t]*)`;
const CREDENTIAL_VALUE = String.raw`(?:${QUOTED_VALUE}|[^\s,;&"']+)`;
// eslint-disable-next-line security/detect-non-literal-regexp -- All fragments are fixed patterns defined above.
const SECRET_HEADER = new RegExp(String.raw`${HEADER_LABEL}(?:${QUOTED_VALUE}|[^\r\n]*)`, "giu");
// eslint-disable-next-line security/detect-non-literal-regexp -- All fragments are fixed patterns defined above.
const SECRET_VALUE = new RegExp(`${SECRET_LABEL}${CREDENTIAL_VALUE}`, "giu");
// eslint-disable-next-line security/detect-non-literal-regexp -- All fragments are fixed patterns defined above.
const STDERR_SECRET_VALUE = new RegExp(`${STDERR_SECRET_LABEL}${CREDENTIAL_VALUE}`, "giu");

const redactCredentials = (text: string, values: RegExp): string =>
  text
    .replaceAll(URL_CREDENTIALS, "$1[скрыто]@")
    .replaceAll(SECRET_HEADER, "$1[скрыто]")
    .replaceAll(/(\bbearer[ \t]+)[^\s,;"']+/giu, "$1[скрыто]")
    .replaceAll(values, "$1[скрыто]");

/** Redacts labelled credentials from text presented locally, preserving ordinary details. */
export const redactDiagnosticSecrets = (text: string): string =>
  redactCredentials(text, SECRET_VALUE);

// A bare `token=` in program output is usually a lexer's word, as in `token=PLUS`. A long value is more
// likely a credential; sixteen characters is above any token name and below any session id or signed token.
const LONG_BARE_TOKEN =
  /(\btoken["']?[ \t]*[=:][ \t]*)(?:"[^"\r\n]{16,}"|'[^'\r\n]{16,}'|[^\s,;&"']{16,})/giu;

/** Redacts labelled credentials from text presented locally, preserving ordinary details. */
export const redactDiagnosticSecrets = (text: string): string =>
  redactCredentials(text, SECRET_VALUE);

/** A bare token label in program output can refer to a lexer token. */
export const redactStderrSecrets = (text: string): string =>
  redactCredentials(text, STDERR_SECRET_VALUE)
    .replaceAll(LONG_BARE_TOKEN, "$1[скрыто]")
    .replaceAll(/\bhttps?:\/\/[^\s"'<>]+/giu, (url) =>
      url.replaceAll(/([?&#]token=)[^&#]+/giu, "$1[скрыто]"),
    );

/** Reads a reported reason without serializing an arbitrary object or its cause. */
export const diagnosticErrorText = (error: unknown): string | undefined => {
  if (error instanceof Error) {
    const reason = [error.name, error.message].filter(Boolean).join(": ");
    return reason === "" ? undefined : reason;
  }
  return typeof error === "string" && error.trim() !== "" ? error : undefined;
};

const redactedRequest = (
  requestDiagnostic: RequestDiagnostic | undefined,
  redact: (text: string) => string,
): { readonly requestDiagnostic?: RequestDiagnostic } =>
  requestDiagnostic === undefined
    ? {}
    : {
        requestDiagnostic: {
          ...requestDiagnostic,
          operation: redact(requestDiagnostic.operation),
          resource: redact(requestDiagnostic.resource),
        },
      };

const extractReason = (kind: ProviderErrorKind, message: string): string | undefined => {
  const prefix = `${kind} (`;
  if (message.startsWith(prefix) && message.endsWith(")")) {
    return message.slice(prefix.length, -1);
  }
  return message === kind ? undefined : message;
};

const recoveredFailureDetails = (
  error: ProviderError,
  redact: (text: string) => string,
): FailureDetail => {
  const { kind, message, userMessage, uiDiagnostic, requestDiagnostic } = error;
  const reason = extractReason(kind, message);
  return {
    ...(reason !== undefined && { reason: redact(reason) }),
    ...(userMessage !== undefined && { userMessage: redact(userMessage) }),
    ...(uiDiagnostic !== undefined && { uiDiagnostic: redact(uiDiagnostic) }),
    ...redactedRequest(requestDiagnostic, redact),
  };
};

/** A new error for recovery UI, without the original cause or response. */
export const providerFailureForUi = (error: unknown, password?: string): ProviderError => {
  const redact = (text: string) =>
    redactDiagnosticSecrets(
      password === undefined || password === "" ? text : text.replaceAll(password, "[скрыто]"),
    );
  if (!isProviderError(error)) {
    const reason = diagnosticErrorText(error);
    return providerError(
      { kind: "protocol", retryable: false },
      undefined,
      reason === undefined ? undefined : { uiDiagnostic: redact(reason) },
    );
  }
  const { kind, retryable, retryAfterMs } = error;
  const failure: Failure =
    kind === "submitOutcomeUnknown" ? { kind, retryable: false } : { kind, retryable };
  return Object.assign(
    providerError(failure, undefined, recoveredFailureDetails(error, redact)),
    retryAfterMs === undefined ? {} : { retryAfterMs },
  );
};
