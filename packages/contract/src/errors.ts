import { isProviderNotice, type ProviderNotice, redactNotice } from "./notice.ts";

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
  readonly source?: "publication";
  readonly operation: string;
  readonly resource: string;
  readonly status?: number;
};

/** UI actions use kind/retryable. Providers may supply trusted display copy separately from diagnostics. */
export type ProviderError = Error & {
  readonly notice?: ProviderNotice;
  readonly diagnosticKey?: "invalidQuestionResponse";
  readonly uiDiagnostic?: string;
  readonly requestDiagnostic?: RequestDiagnostic;
  /** Short machine-readable error code supplied by the provider or runner (for example `asset_load`). */
  readonly code?: string;
  /** Request timeout that elapsed, in milliseconds. */
  readonly timeoutMs?: number;
  /** Wait the server asked for before another attempt, in milliseconds. */
  readonly retryAfterMs?: number;
  /** Unix millisecond when another attempt is allowed. Unlike the delay, it stays true while the error is shown later. */
  readonly retryAt?: number;
  readonly httpStatus?: number;
  readonly kind: ProviderErrorKind;
  readonly retryable: boolean;
};

export type FailureLine = {
  /** What failed, for example `HTTP 403`, `Timeout after 1000 ms` or `invalidCredentials 18`. */
  readonly head: string;
  /** The request it failed on: a URL, or a method with a path when the host names requests that way. */
  readonly request?: string;
  /** The name of the operation, when the request alone does not identify it. */
  readonly operation?: string;
  /** Remaining specifics. Empty ones are dropped. */
  readonly details?: readonly (string | undefined)[];
};

// One technical line for the screen and the clipboard, read as a sentence:
// `HTTP 403 on https://judge.example/cgi-bin/new-register by login-json, timeout`.
export const formatFailureLine = ({
  head,
  request,
  operation,
  details = [],
}: FailureLine): string => {
  const specifics = details.filter((part) => part !== undefined && part !== "");
  return (
    head +
    (request === undefined ? "" : ` on ${request}`) +
    (operation === undefined ? "" : ` by ${operation}`) +
    (specifics.length > 0 ? `, ${specifics.join(", ")}` : "")
  );
};

/** A rejection reason is a short machine-readable code supplied by the judge and must exclude request data. */
export type FailureDetail = {
  readonly httpStatus?: number;
  readonly reason?: string;
  readonly timeoutMs?: number;
  readonly code?: string;
  readonly retryAfterMs?: number;
  readonly retryAt?: number;
  readonly notice?: ProviderNotice;
  readonly diagnosticKey?: "invalidQuestionResponse";
  readonly uiDiagnostic?: string;
  readonly requestDiagnostic?: RequestDiagnostic;
};

const failureMessage = (kind: ProviderErrorKind, detail?: FailureDetail): string => {
  if (detail === undefined) {
    return kind;
  }
  if (detail.httpStatus !== undefined) {
    return `${kind} (HTTP ${detail.httpStatus})`;
  }
  if (detail.timeoutMs !== undefined) {
    return `${kind} (${detail.timeoutMs} ms)`;
  }
  return detail.reason === undefined ? kind : `${kind} (${detail.reason})`;
};

const failureTimingAndCode = (detail: FailureDetail): FailureDetail => ({
  ...(detail.diagnosticKey !== undefined && { diagnosticKey: detail.diagnosticKey }),
  ...(detail.httpStatus !== undefined && { httpStatus: detail.httpStatus }),
  ...(detail.timeoutMs !== undefined && { timeoutMs: detail.timeoutMs }),
  ...(detail.code !== undefined && { code: detail.code }),
  ...(detail.retryAfterMs !== undefined && { retryAfterMs: detail.retryAfterMs }),
  ...(detail.retryAt !== undefined && { retryAt: detail.retryAt }),
});

const failureDiagnostics = (detail: FailureDetail): FailureDetail => ({
  ...(detail.notice !== undefined && { notice: detail.notice }),
  ...(detail.requestDiagnostic !== undefined && { requestDiagnostic: detail.requestDiagnostic }),
  ...(detail.uiDiagnostic !== undefined && {
    uiDiagnostic: redactDiagnosticSecrets(detail.uiDiagnostic),
  }),
});

/** Only numeric details and safe judge codes belong in the message. Keep raw transport text in cause. */
export const providerError = (
  { kind, retryable }: Failure,
  cause: unknown,
  detail?: FailureDetail,
): ProviderError =>
  Object.assign(new Error(failureMessage(kind, detail), { cause }), {
    kind,
    retryable,
    ...(detail !== undefined && failureTimingAndCode(detail)),
    ...(detail !== undefined && failureDiagnostics(detail)),
  });

/** Parses an HTTP `Retry-After` header (delta-seconds or HTTP-date) into a non-negative delay in ms. */
export const parseRetryAfterMs = (
  header: null | string | undefined,
  now: number = Date.now(),
): number | undefined => {
  const trimmed = header?.trim();
  if (trimmed === undefined || trimmed === "") {
    return undefined;
  }
  if (/^\d+$/u.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isSafeInteger(seconds) ? seconds * 1000 : undefined;
  }
  const date = new Date(trimmed);
  const parsed = date.getTime();
  return Number.isFinite(parsed) && date.toUTCString() === trimmed
    ? Math.max(0, parsed - now)
    : undefined;
};

const isErrorKind = (value: unknown): value is ProviderErrorKind =>
  ERROR_KINDS.some((kind) => kind === value);

export const isProviderError = (error: unknown): error is ProviderError =>
  error instanceof Error &&
  "kind" in error &&
  isErrorKind(error.kind) &&
  (!("notice" in error) || isProviderNotice(error.notice)) &&
  "cause" in error &&
  "retryable" in error &&
  typeof error.retryable === "boolean" &&
  (error.kind !== "submitOutcomeUnknown" || !error.retryable);

// The closing quote is optional: a truncated dump can cut a credential before it.
const QUOTED_VALUE = /"(?:[^"\\\r\n]|\\[^\r\n])*"?|'(?:[^'\\\r\n]|\\[^\r\n])*'?/u.source;
const URL_CREDENTIALS = /(\bhttps?:\/\/)[^\s/@]+@/giu;
const CREDENTIAL_LABEL =
  /password|(?:old|new)?passwd[12]?|secret|sid|ejsid|hse[-_]?allowance|пароль/u.source;
// Each optional part is a fixed word with one separator, so matching cannot backtrack exponentially.
const TOKEN_KIND =
  // eslint-disable-next-line security/detect-unsafe-regex -- See above.
  /(?:hse[-_]?chat[-_]?)?(?:access|refresh|api|auth|csrf|id|session|browser|allowance|turnstile)/u
    .source;
const TOKEN_LABEL = `(?:${CREDENTIAL_LABEL}|токен|(?:${TOKEN_KIND}[-_]?)?token)`;
// Unlike `\b`, these see Cyrillic letters. The first also finds a label after an underscore, as in `user_password`.
// After "логин или" or "login or" the word ends a sentence about a refused sign-in, and its cause follows.
const LABEL_START = /(?<![\p{L}\p{N}])(?<!(?:логин или|login or|username or)[ \t])/u.source;
const STDERR_LABEL_START = /(?<![\p{L}\p{N}_])/u.source;
const HEADER_NAME = String.raw`${LABEL_START}(?:proxy-authorization|authorization|set-cookie|cookie)["']?[ \t]*[:=][ \t]*`;
// eslint-disable-next-line security/detect-non-literal-regexp -- All fragments are fixed patterns defined above.
const SECRET_VALUE = new RegExp(
  String.raw`(${LABEL_START}${TOKEN_LABEL}["']?[ \t]*[=:][ \t]*)(?:${QUOTED_VALUE}|[^\s,;&"']+)`,
  "giu",
);
// eslint-disable-next-line security/detect-non-literal-regexp -- All fragments are fixed patterns defined above.
const STDERR_SECRET_VALUE = new RegExp(
  String.raw`(${STDERR_LABEL_START}(?:${CREDENTIAL_LABEL}|${TOKEN_KIND}[-_]token)["']?[ \t]*[=:][ \t]*)(?:${QUOTED_VALUE}|[^\s,;&"']+)`,
  "giu",
);
const HIDDEN = String.raw`\[(?:скрыто|redacted)\]`;
// eslint-disable-next-line security/detect-non-literal-regexp -- All fragments are fixed patterns defined above.
const SECRET_HEADER = new RegExp(
  String.raw`(${HEADER_NAME})(?:${HIDDEN}(?=$|[\r\n)]|[ \t]*·|[ \t]+(?:on|by)[ \t])|${QUOTED_VALUE}|[^\r\n]*)`,
  "giu",
);

/** Replaces every credential of one kind with the placeholder, keeping its label. */
const redactCredentials = (text: string, values: RegExp, mask = "[скрыто]"): string =>
  text
    .replaceAll(URL_CREDENTIALS, (_match, label: string) => `${label + mask}@`)
    .replaceAll(SECRET_HEADER, (_match, label: string) => label + mask)
    .replaceAll(/(\bbearer[ \t]+)[^\s,;"']+/giu, (_match, label: string) => label + mask)
    .replaceAll(values, (_match, label: string) => label + mask);

// A bare `token=` in program output is usually a lexer's word, as in `token=PLUS`. A long value is more
// likely a credential; sixteen characters is above any token name and below any session id or signed token.
const LONG_BARE_TOKEN =
  /(\btoken["']?[ \t]*[=:][ \t]*)(?:"[^"\r\n]{16,}"|'[^'\r\n]{16,}'|[^\s,;&"']{16,})/giu;

// A credential that is already hidden, in each form the masks above leave it. `code=` is masked only during
// sign-in, where an unqualified code is the authorization code.
const HIDDEN_CREDENTIAL = [
  `(?:${TOKEN_LABEL}|code)["']?[ \t]*[=:][ \t]*${HIDDEN}`,
  `${HEADER_NAME}${HIDDEN}`,
  `bearer[ \t]+${HIDDEN}`,
].join("|");
const JOINED = String.raw`[^\S\r\n]*[;,&][^\S\r\n]*`;

const hiddenAfterSeparator = (): string => `${JOINED}(?:${HIDDEN_CREDENTIAL})`;
const leadingHiddenWithSeparator = (): string => `^(?:${HIDDEN_CREDENTIAL})${JOINED}`;
const hiddenAloneOnLine = (): string => `^[ \t]*(?:${HIDDEN_CREDENTIAL})[ \t]*$`;

// The three patterns are built from the fixed fragments above.
// eslint-disable-next-line security/detect-non-literal-regexp -- see the line above
const HIDDEN_AFTER_SEPARATOR = new RegExp(hiddenAfterSeparator(), "giu");
// eslint-disable-next-line security/detect-non-literal-regexp -- built from the fixed fragments above
const LEADING_HIDDEN_WITH_SEPARATOR = new RegExp(leadingHiddenWithSeparator(), "iu");
// eslint-disable-next-line security/detect-non-literal-regexp -- built from the fixed fragments above
const LINE_OF_HIDDEN_CREDENTIAL = new RegExp(hiddenAloneOnLine(), "iu");

/** One line without its hidden credentials: each leaves with the separator before it, a leading one with the one after. */
const withoutHiddenCredentials = (line: string): string =>
  line.replaceAll(HIDDEN_AFTER_SEPARATOR, "").replace(LEADING_HIDDEN_WITH_SEPARATOR, "");

const PRIVATE_PARAM_EXACT =
  /^(?:ejsid|sid|session|sessionid|phpsessid|jsessionid|password|(?:old|new)?passwd[12]?|secret|auth|cookie|hseallowance)$/u;
const PRIVATE_PARAM_SUFFIX =
  /(?:password|(?:old|new)?passwd[12]?|secret|token|sessionid|ejsid|hseallowance)$/u;

/** Matches sensitive URL parameter names consistently across redaction and address prefill. */
export const isSensitiveParamName = (rawName: string): boolean => {
  const name = rawName.toLowerCase().replaceAll(/[-_]/gu, "");
  return PRIVATE_PARAM_EXACT.test(name) || PRIVATE_PARAM_SUFFIX.test(name);
};

/** Redacts credentials from text presented locally: a hidden one is taken out, ordinary details stay. */
export const redactDiagnosticSecrets = (text: string, mask = "[скрыто]"): string =>
  text
    .split("\n")
    .map((line) => redactCredentials(line, SECRET_VALUE, mask))
    .map((line) => withoutHiddenCredentials(line))
    .filter((line) => !LINE_OF_HIDDEN_CREDENTIAL.test(line))
    .join("\n");

/** A bare token label in program output can refer to a lexer token. */
export const redactStderrSecrets: (text: string, mask?: string) => string = (
  text,
  mask = "[скрыто]",
) => {
  return redactCredentials(text, STDERR_SECRET_VALUE, mask)
    .replaceAll(LONG_BARE_TOKEN, (_match, label: string) => label + mask)
    .replaceAll(/\bhttps?:\/\/[^\s"'<>]+/giu, (url) =>
      url.replaceAll(/([?&#]token=)[^&#]+/giu, (_match, label: string) => label + mask),
    );
};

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
  const { kind, message, httpStatus, timeoutMs, notice, uiDiagnostic, requestDiagnostic } = error;
  const reason =
    httpStatus === undefined && timeoutMs === undefined ? extractReason(kind, message) : undefined;
  return {
    ...failureTimingAndCode(error),
    ...(reason !== undefined && { reason: redact(reason) }),
    ...(notice !== undefined && { notice: redactNotice(notice, redact) }),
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
  const { kind, retryable } = error;
  const failure: Failure =
    kind === "submitOutcomeUnknown" ? { kind, retryable: false } : { kind, retryable };
  return providerError(failure, undefined, recoveredFailureDetails(error, redact));
};
