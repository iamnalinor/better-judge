import {
  diagnosticErrorText,
  isProviderError,
  type ProviderErrorKind,
  redactDiagnosticSecrets,
} from "@better-judge/contract";

import { projectProviderError } from "../../app/safe-error.ts";

export type ErrorCopy = {
  readonly title: string;
  readonly description: string;
  readonly summary?: string;
  readonly diagnostic?: string;
  readonly kind?: ProviderErrorKind;
  readonly userMessage?: string;
  /** Unix millisecond when the server allows another attempt. */
  readonly retryAt?: number;
};

const TITLES: Readonly<Record<ProviderErrorKind, string>> = {
  offline: "Нет связи с сервером",
  timeout: "Таймаут запроса к серверу",
  sessionExpired: "Сессия истекла",
  invalidCredentials: "Не удалось войти",
  accountUnavailable: "Общий вход недоступен",
  forbidden: "Доступ запрещён",
  notFound: "Не найдено",
  contestNotRunning: "Контест недоступен",
  rateLimited: "Слишком много запросов",
  protocol: "Неожиданный ответ сервера",
  submitOutcomeUnknown: "Результат отправки неизвестен",
};

const DEFAULT_TITLE = "Не удалось выполнить запрос";
const DESCRIPTIONS: Readonly<Partial<Record<ProviderErrorKind, string>>> = {
  sessionExpired: "Требуется повторный вход, чтобы продолжить работу",
  accountUnavailable: "На этом сервере недоступен API общего входа eJudge",
  contestNotRunning: "Контест ещё не начался или уже завершён",
  rateLimited: "Подожди немного и повтори",
  submitOutcomeUnknown:
    "Соединение прервалось до ответа сервера — посылка могла дойти. Проверь список посылок, прежде чем отправлять повторно.",
};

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

/** Projects a failure for local display and clipboard use. */
export const describeUiError = (error: unknown): ErrorCopy => {
  if (!isProviderError(error)) {
    return {
      title: DEFAULT_TITLE,
      description: "",
      summary: redactDiagnosticSecrets(diagnosticErrorText(error) ?? "Браузер не сообщил причину"),
    };
  }
  const { diagnostic, kind, retryAt, userMessage } = projectProviderError(error);
  const title = TITLES[kind];
  const description = DESCRIPTIONS[kind] ?? "";
  const explanation =
    userMessage === undefined || userMessage === title ? description : userMessage;
  // The provider's copy also appears inline with its punctuation; only the panel's description drops it.
  const panelDescription = omitTerminalPeriod(explanation);
  return {
    title,
    description:
      kind === "submitOutcomeUnknown" && explanation !== description
        ? [explanation, description].join(" ")
        : panelDescription,
    summary: diagnostic,
    ...(userMessage !== undefined && { userMessage }),
    ...(retryAt !== undefined && { retryAt }),
    kind,
  };
};

const isResourceRefusal = (error: unknown): boolean =>
  isProviderError(error) &&
  error.kind === "forbidden" &&
  error.code !== "host_permission" &&
  error.code !== "host_permission_check_failed";

export const describePageError = (error: unknown, resource?: "problem"): ErrorCopy => {
  const copy = describeUiError(error);
  const isForbidden = isResourceRefusal(error);
  const refusalTitle = resource === "problem" ? "Эта задача недоступна" : "Нет доступа к ресурсу";
  const title = isForbidden ? refusalTitle : copy.title;
  const isDuplicate =
    copy.description === title ||
    copy.description === copy.title ||
    (isForbidden && copy.description === "Эта задача недоступна");
  const description = isDuplicate ? "" : copy.description;
  return withCopyableMessage({ ...copy, title, description });
};

/** Without a technical line, the message of the provider becomes the line that can be copied. */
export const withCopyableMessage = (copy: ErrorCopy): ErrorCopy =>
  copy.kind !== "submitOutcomeUnknown" &&
  copy.description !== "" &&
  copy.userMessage !== undefined &&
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
  ).trim();

/** Formats one copyable diagnostic for compact forms and inline panels, after a label and a colon. */
export const formatInlineError = (error: unknown, title?: string): string => {
  const copy = describeUiError(error);
  // A sentence of one ends before the colon without its period, as it does in a panel's description.
  const label = omitTerminalPeriod(title ?? copy.userMessage ?? copy.title);
  // The summary is already redacted. Redacting the joined line would take the cause after "или пароль:" for a password.
  const safeLabel = redactDiagnosticSecrets(label);
  const summary = visibleSummary(copy);
  return summary === undefined ? safeLabel : `${safeLabel}: ${summary}`;
};
