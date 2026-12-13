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

// These messages also appear inline as part of the copyable diagnostic. Only
// the separate description on the error panel drops their final period.
const STATIC_PROVIDER_DESCRIPTIONS = new Set([
  "На этом сервере недоступен API общего входа eJudge.",
  "eJudge вернул некорректный ответ API общего входа.",
  "Смените пароль на сайте eJudge, затем вернитесь в Better Judge.",
  "Для чтения страницы eJudge нужен браузер с поддержкой DOM.",
  "Войдите в аккаунт eJudge, чтобы открыть контест.",
  "Исчерпан лимит попыток чтения статуса контеста.",
]);

/** Projects a failure for local display and clipboard use. */
export const describeUiError = (error: unknown): ErrorCopy => {
  if (!isProviderError(error)) {
    return {
      title: DEFAULT_TITLE,
      description: "",
      summary: redactDiagnosticSecrets(diagnosticErrorText(error) ?? "Браузер не сообщил причину"),
    };
  }
  const { kind, diagnostic, userMessage } = projectProviderError(error);
  const title = TITLES[kind];
  const description = DESCRIPTIONS[kind] ?? "";
  const explanation =
    userMessage === undefined || userMessage === title ? description : userMessage;
  const panelDescription = STATIC_PROVIDER_DESCRIPTIONS.has(explanation)
    ? explanation.slice(0, -1)
    : explanation;
  return {
    title,
    description:
      kind === "submitOutcomeUnknown" && explanation !== description
        ? [explanation, description].join(" ")
        : panelDescription,
    summary: diagnostic,
    ...(userMessage !== undefined && { userMessage }),
    kind,
  };
};

export const describePageError = (error: unknown, resource?: "problem"): ErrorCopy => {
  const copy = describeUiError(error);
  if (copy.kind !== "forbidden") {
    return copy;
  }
  return {
    ...copy,
    description: "",
    title: resource === "problem" ? "Эта задача недоступна" : "Нет доступа к ресурсу",
  };
};

export const errorPanelSummary = (copy: ErrorCopy, operation?: string): string =>
  redactDiagnosticSecrets(
    [operation, copy.summary ?? copy.diagnostic ?? copy.description].filter(Boolean).join(". "),
  );

/** Formats one copyable diagnostic for compact forms and inline panels. */
export const formatInlineError = (error: unknown, title?: string): string => {
  const copy = describeUiError(error);
  const label = title ?? copy.userMessage ?? copy.title;
  const diagnostic = copy.summary === "invalidCredentials" ? undefined : copy.summary;
  return diagnostic === undefined ? label : redactDiagnosticSecrets(`${label}: ${diagnostic}`);
};
