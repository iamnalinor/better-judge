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

const ERROR_REASONS = [
  "accessDenied",
  "accountServiceUnavailable",
  "contestFinished",
  "contestNotStarted",
  "contestUnavailable",
  "databaseFailure",
  "disqualified",
  "duplicateSubmission",
  "invalidContestId",
  "invalidLanguageId",
  "invalidLogin",
  "invalidParameter",
  "invalidProblemId",
  "invalidRunId",
  "invalidSession",
  "invalidSubmissionId",
  "languageDisabled",
  "languageDisabledForProblem",
  "languageUnavailable",
  "participantsSuspended",
  "pluginUnavailable",
  "problemDeadlinePassed",
  "problemUnavailable",
  "rateExceeded",
  "registrationIncomplete",
  "reportMissing",
  "reportUnavailable",
  "reportViewingDisabled",
  "serviceUnavailable",
  "sourceMissing",
  "sourceUnavailable",
  "sourceViewingDisabled",
  "submissionQuotaExceeded",
  "testMissing",
  "testUnavailable",
  "tooManyAttempts",
  "unknownLogin",
] as const;

/** Optional, provider-independent explanation for presenting a more precise error. */
export type ProviderErrorReason = (typeof ERROR_REASONS)[number];

type Failure =
  | { readonly kind: "submitOutcomeUnknown"; readonly retryable: false }
  | {
      readonly kind: Exclude<ProviderErrorKind, "submitOutcomeUnknown">;
      readonly retryable: boolean;
    };

/** Only the message is displayable. The underlying cause stays available for local diagnostics. */
export type ProviderError = Error & {
  readonly reason?: ProviderErrorReason;
  readonly kind: ProviderErrorKind;
  readonly retryable: boolean;
};

/** A rejection reason is a short machine-readable code supplied by the judge and must exclude request data. */
type FailureDetail =
  | { readonly httpStatus: number }
  | { readonly reason: string; readonly userReason?: ProviderErrorReason }
  | { readonly timeoutMs: number };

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
    ...(detail !== undefined && "userReason" in detail && { reason: detail.userReason }),
  });

const isErrorKind = (value: unknown): value is ProviderErrorKind =>
  ERROR_KINDS.some((kind) => kind === value);

export const isProviderError = (error: unknown): error is ProviderError =>
  error instanceof Error &&
  "kind" in error &&
  isErrorKind(error.kind) &&
  (!("reason" in error) || ERROR_REASONS.some((reason) => reason === error.reason)) &&
  "cause" in error &&
  "retryable" in error &&
  typeof error.retryable === "boolean" &&
  (error.kind !== "submitOutcomeUnknown" || !error.retryable);
