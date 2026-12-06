const ERROR_KINDS = [
  "offline",
  "timeout",
  "sessionExpired",
  "invalidCredentials",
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

/** Only the message is displayable. The underlying cause stays available for local diagnostics. */
export type ProviderError = Error & {
  readonly kind: ProviderErrorKind;
  readonly retryable: boolean;
};

type FailureDetail = { readonly httpStatus: number } | { readonly timeoutMs: number };

const failureMessage = (kind: ProviderErrorKind, detail?: FailureDetail): string => {
  if (detail === undefined) {
    return kind;
  }
  return "httpStatus" in detail
    ? `${kind} (HTTP ${detail.httpStatus})`
    : `${kind} (${detail.timeoutMs} ms)`;
};

/** Build a safe message from domain facts. Arbitrary transport text can contain credentials. */
export const providerError = (
  { kind, retryable }: Failure,
  cause: unknown,
  detail?: FailureDetail,
): ProviderError =>
  Object.assign(new Error(failureMessage(kind, detail), { cause }), { kind, retryable });

const isErrorKind = (value: unknown): value is ProviderErrorKind =>
  ERROR_KINDS.some((kind) => kind === value);

export const isProviderError = (error: unknown): error is ProviderError =>
  error instanceof Error &&
  "kind" in error &&
  isErrorKind(error.kind) &&
  "cause" in error &&
  "retryable" in error &&
  typeof error.retryable === "boolean" &&
  (error.kind !== "submitOutcomeUnknown" || !error.retryable);
