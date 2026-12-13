import {
  isProviderError,
  type ProviderErrorKind,
  redactDiagnosticSecrets,
} from "@better-judge/contract";

import {
  projectErrorForLog,
  projectProviderError,
  type SafeLogError,
} from "../../app/safe-error.ts";

export type ErrorCopy = {
  readonly title: string;
  readonly description: string;
  readonly summary?: string;
  readonly diagnostic?: string;
  readonly kind?: ProviderErrorKind;
  readonly userMessage?: string;
};

type KindCopy = {
  readonly title: string;
  readonly description: string;
};

const PROVIDER_ERROR_COPY: Readonly<Record<ProviderErrorKind, KindCopy>> = {
  offline: {
    title: "Нет связи с сервером",
    description: "Не удалось установить соединение. Проверь подключение и попробуй снова.",
  },
  timeout: {
    title: "Сервер не ответил вовремя",
    description: "Превышено время ожидания ответа от сервера.",
  },
  sessionExpired: {
    title: "Сессия истекла",
    description: "Требуется повторный вход, чтобы продолжить работу.",
  },
  invalidCredentials: {
    title: "Не удалось войти",
    description: "Сервер отклонил вход.",
  },
  accountUnavailable: {
    title: "Общий вход недоступен",
    description: "На этом сервере недоступен API общего входа eJudge.",
  },
  forbidden: {
    title: "Доступ запрещён",
    description: "У этого аккаунта нет прав для просмотра запрошенного ресурса.",
  },
  notFound: {
    title: "Не найдено",
    description: "Запрошенный контест, задача или посылка не найдены.",
  },
  contestNotRunning: {
    title: "Контест недоступен",
    description: "Контест ещё не начался или уже завершён.",
  },
  rateLimited: {
    title: "Слишком много запросов",
    description: "Сервер временно ограничил частоту обращений. Подожди немного и повтори.",
  },
  protocol: {
    title: "Неожиданный ответ сервера",
    description: "Провайдер получил ответ в неподдерживаемом или повреждённом формате.",
  },
  submitOutcomeUnknown: {
    title: "Результат отправки неизвестен",
    description:
      "Соединение прервалось до ответа сервера — посылка могла дойти. Проверь список посылок, прежде чем отправлять повторно.",
  },
};

const formatSafeSummary = (safe: SafeLogError): string => {
  if ("name" in safe) {
    return `${safe.name}: ${safe.message}`;
  }
  return safe.detail === undefined ? safe.kind : `${safe.kind}: ${safe.detail}`;
};

/** Maps any thrown error into safe Russian UI copy paired with concrete technical detail (no secrets). */
export const describeUiError = (error: unknown): ErrorCopy => {
  if (isProviderError(error)) {
    const safe = projectProviderError(error);
    const copy = PROVIDER_ERROR_COPY[safe.kind];
    const userMessage =
      safe.userMessage === undefined ? undefined : redactDiagnosticSecrets(safe.userMessage);
    const summary = safe.detail === undefined ? safe.message : `${safe.kind}: ${safe.detail}`;
    return {
      title: copy.title,
      description: userMessage ?? copy.description,
      ...(userMessage === undefined
        ? { summary: redactDiagnosticSecrets(summary) }
        : { diagnostic: redactDiagnosticSecrets(summary), userMessage }),
      kind: safe.kind,
    };
  }
  return {
    title: "Не удалось выполнить запрос",
    description: "Подробности ошибки указаны ниже.",
    summary: formatSafeSummary(projectErrorForLog(error)),
  };
};

/** Formats a single-line inline error message with concrete technical detail for forms. */
export const formatInlineError = (error: unknown): string => {
  const copy = describeUiError(error);
  if (copy.userMessage !== undefined) {
    return copy.userMessage;
  }
  if (copy.kind === "invalidCredentials") {
    const detail = isProviderError(error) ? projectProviderError(error).detail : undefined;
    return detail === undefined ? copy.title : `${copy.title} (${redactDiagnosticSecrets(detail)})`;
  }
  return copy.summary === undefined ? copy.title : `${copy.title}: ${copy.summary}`;
};
