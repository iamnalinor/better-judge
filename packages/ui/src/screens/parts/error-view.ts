import {
  diagnosticErrorText,
  isProviderError,
  type ProviderErrorKind,
  redactDiagnosticSecrets,
} from "@better-judge/contract";

import { formatNotice, localizeDiagnostic, projectProviderError } from "../../app/safe-error.ts";
import { type Messages, ru } from "../../i18n/messages.ts";

export type ErrorCopy = {
  readonly title: string;
  readonly description: string;
  readonly summary?: string;
  readonly diagnostic?: string;
  readonly kind?: ProviderErrorKind;
  readonly notice?: string;
  readonly serverErrorDetail?: string;
  readonly mask?: string;
  /** Unix millisecond when the server allows another attempt. */
  readonly retryAt?: number;
};

const titles = (m: Messages): Readonly<Record<ProviderErrorKind, string>> => ({
  offline: m.offline,
  timeout: m.timeout,
  sessionExpired: m.expired,
  invalidCredentials: m.signInFailed,
  accountUnavailable: m.noAccount,
  forbidden: m.forbidden,
  notFound: m.missing,
  contestNotRunning: m.contestUnavailable,
  rateLimited: m.rateLimited,
  protocol: m.unexpected,
  submitOutcomeUnknown: m.submissionUnknown,
});

const descriptions = (m: Messages): Readonly<Partial<Record<ProviderErrorKind, string>>> => ({
  sessionExpired: m.signInRequired,
  accountUnavailable: m.noApi,
  contestNotRunning: m.contestInactive,
  rateLimited: m.wait,
  submitOutcomeUnknown: m.checkSubmissions,
});

// The sentence ends at a period, question mark, exclamation mark or ellipsis followed by a space or the end.
// A decimal point or a cut word like "т.е." does not end one.
const SENTENCE_END = /(?<=[.!?…])(?=\s|$)/gu;

/** A description of one sentence has no final period; two or more sentences keep their punctuation. */
export const omitTerminalPeriod = (text: string): string => {
  if (!text.endsWith(".")) {
    return text;
  }
  const marks = text.match(SENTENCE_END);
  return marks !== null && marks.length === 1 ? text.slice(0, -1) : text;
};

const descriptionFor = (
  notice: unknown,
  message: string | undefined,
  description: string,
): string =>
  message === undefined || notice === "forbidden" || notice === "contestUnavailable"
    ? description
    : message;

const describeUnknown = (error: unknown, m: Messages): ErrorCopy => ({
  title: m.failedRequest,
  description: "",
  summary: localizeDiagnostic(redactDiagnosticSecrets(diagnosticErrorText(error) ?? m.noReason), m),
  mask: m.redacted,
});

/** Projects a failure for local display and clipboard use. */
export const describeUiError = (error: unknown, m: Messages = ru): ErrorCopy => {
  if (!isProviderError(error)) {
    return describeUnknown(error, m);
  }
  const { diagnostic, kind, retryAt, notice } = projectProviderError(error);
  const title = titles(m)[kind];
  const description = descriptions(m)[kind] ?? "";
  const message = notice === undefined ? undefined : formatNotice(notice, m);
  const explanation = descriptionFor(notice, message, description);
  // The provider's copy also appears inline with its punctuation; only the panel's description drops it.
  const panelDescription = omitTerminalPeriod(explanation);
  return {
    title,
    description:
      kind === "submitOutcomeUnknown" && notice !== undefined
        ? [explanation, description].join(" ")
        : panelDescription,
    summary: localizeDiagnostic(diagnostic, m),
    mask: m.redacted,
    ...(message !== undefined && { notice: message }),
    ...(notice === "questionServerError" && { serverErrorDetail: m.rejectedQuestion }),
    ...(retryAt !== undefined && { retryAt }),
    kind,
  };
};

const isResourceRefusal = (error: unknown): boolean =>
  isProviderError(error) &&
  error.kind === "forbidden" &&
  error.code !== "host_permission" &&
  error.code !== "host_permission_check_failed";

export const describePageError = (
  error: unknown,
  { resource, m = ru }: { readonly resource?: "problem" | undefined; readonly m?: Messages } = {},
): ErrorCopy => {
  const copy = describeUiError(error, m);
  const isForbidden = isResourceRefusal(error);
  const refusalTitle = resource === "problem" ? m.unavailableProblem : m.resourceDenied;
  const title = isForbidden ? refusalTitle : copy.title;
  const description =
    isForbidden && isProviderError(error) && error.notice === "problemUnavailable"
      ? ""
      : copy.description;
  return withCopyableMessage({ ...copy, title, description });
};

/** Without a technical line, the message of the provider becomes the line that can be copied. */
export const withCopyableMessage = (copy: ErrorCopy): ErrorCopy =>
  copy.kind !== "submitOutcomeUnknown" &&
  copy.description !== "" &&
  copy.notice !== undefined &&
  visibleSummary(copy) === undefined
    ? { ...copy, description: "", summary: copy.description }
    : copy;

const cleanOptionalText = (value: string | undefined): string | undefined => {
  if (value === undefined) {
    return undefined;
  }
  const clean = redactDiagnosticSecrets(value).trim();
  return clean === "" ? undefined : clean;
};

const visibleSummary = (copy: ErrorCopy): string | undefined => {
  const summary = cleanOptionalText(copy.summary);
  return summary === copy.kind ? undefined : summary;
};

export const errorPanelSummary = (copy: ErrorCopy, operation?: string): string =>
  redactDiagnosticSecrets(
    [
      operation,
      visibleSummary(copy) ??
        cleanOptionalText(copy.diagnostic) ??
        (copy.kind === undefined ? copy.description : undefined),
    ]
      .filter(Boolean)
      .join(". "),
  )
    .trim()
    .replaceAll(ru.redacted, () => copy.mask ?? ru.redacted);

/** Formats one copyable diagnostic for compact forms and inline panels, after a label and a colon. */
export const formatInlineError = (
  error: unknown,
  { title, m = ru }: { readonly title?: string | undefined; readonly m?: Messages } = {},
): string => {
  const copy = describeUiError(error, m);
  // A sentence of one ends before the colon without its period, as it does in a panel's description.
  const label = omitTerminalPeriod(title ?? copy.notice ?? copy.title);
  // The summary is already redacted. Redacting the joined line would take the cause after "или пароль:" for a password.
  const safeLabel = redactDiagnosticSecrets(label);
  const summary = visibleSummary(copy);
  return localizeDiagnostic(summary === undefined ? safeLabel : `${safeLabel}: ${summary}`, m);
};
