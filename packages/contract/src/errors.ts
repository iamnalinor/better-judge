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
