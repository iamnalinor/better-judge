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

/** UI actions use kind/retryable. Providers may supply trusted display copy separately from diagnostics. */
export type ProviderError = Error & {
  readonly userMessage?: string;
  readonly retryAfterMs?: number;
  readonly httpStatus?: number;
  readonly kind: ProviderErrorKind;
  readonly retryable: boolean;
};

/** A rejection reason is a short machine-readable code supplied by the judge and must exclude request data. */
type FailureDetail = (
  | { readonly httpStatus: number }
  | { readonly reason: string }
  | { readonly timeoutMs: number }
) & { readonly userMessage?: string };

const failureMessage = (kind: ProviderErrorKind, detail?: FailureDetail): string => {
  if (detail === undefined) {
    return kind;
  }
  if ("reason" in detail) {
    return `${kind} (${detail.reason})`;
  }
  return "httpStatus" in detail
    ? `${kind} (HTTP ${detail.httpStatus})`
    : `${kind} (${detail.timeoutMs} ms)`;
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
const SECRET_LABEL =
  /(\b(?:password|passwd|sid|ejsid|(?:access[-_]|refresh[-_])?token)["']?[ \t]*[=:][ \t]*)/u.source;
// eslint-disable-next-line security/detect-non-literal-regexp -- All fragments are fixed patterns defined above.
const SECRET_HEADER = new RegExp(String.raw`${HEADER_LABEL}(?:${QUOTED_VALUE}|[^\r\n]*)`, "giu");
// eslint-disable-next-line security/detect-non-literal-regexp -- All fragments are fixed patterns defined above.
const SECRET_VALUE = new RegExp(String.raw`${SECRET_LABEL}(?:${QUOTED_VALUE}|[^\s,;&"']+)`, "giu");

/** Redacts labelled credentials from text presented locally, preserving ordinary details. */
export const redactDiagnosticSecrets = (text: string): string =>
  text
    .replaceAll(SECRET_HEADER, "$1[скрыто]")
    .replaceAll(/(\bbearer[ \t]+)[^\s,;"']+/giu, "$1[скрыто]")
    .replaceAll(SECRET_VALUE, "$1[скрыто]");

/** A new error for recovery UI. The provider message is separate from the original response and cause. */
export const providerFailureForUi = (error: unknown, password?: string): ProviderError => {
  if (!isProviderError(error)) {
    return providerError({ kind: "protocol", retryable: false }, undefined);
  }
  const { kind, retryable, userMessage } = error;
  const failure: Failure =
    kind === "submitOutcomeUnknown" ? { kind, retryable: false } : { kind, retryable };
  const redact = (text: string) =>
    redactDiagnosticSecrets(
      password === undefined || password === "" ? text : text.replaceAll(password, "[скрыто]"),
    );
  const message = redact(error.message);
  const prefix = `${kind} (`;
  const reason =
    message.startsWith(prefix) && message.endsWith(")")
      ? message.slice(prefix.length, -1)
      : message;
  if (reason === kind && userMessage === undefined) {
    return providerError(failure, undefined);
  }
  return providerError(failure, undefined, {
    reason,
    ...(userMessage !== undefined && { userMessage: redact(userMessage) }),
  });
};
