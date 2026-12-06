import type { ProviderErrorKind, ProviderErrorReason } from "@better-judge/contract";

const REASON_TITLES: Readonly<Record<ProviderErrorReason, string>> = {
  accessDenied: "Доступ запрещён",
  accountServiceUnavailable: "Сервис учётных записей недоступен",
  contestFinished: "Контест уже завершён",
  contestNotStarted: "Контест ещё не начался",
  contestUnavailable: "Контест недоступен",
  databaseFailure: "Ошибка базы данных проверяющей системы",
  disqualified: "Участник дисквалифицирован",
  duplicateSubmission: "Такое решение уже отправлено",
  invalidContestId: "Неверный идентификатор контеста",
  invalidLanguageId: "Неверный идентификатор языка",
  invalidLogin: "Некорректный логин",
  invalidParameter: "Сервер отклонил параметр запроса",
  invalidProblemId: "Неверный идентификатор задачи",
  invalidRunId: "Неверный идентификатор посылки",
  invalidSession: "Сессия недействительна",
  invalidSubmissionId: "Неверный идентификатор отправки",
  languageDisabled: "Этот язык отключён в контесте",
  languageDisabledForProblem: "Этот язык отключён для задачи",
  languageUnavailable: "Этот язык недоступен для задачи",
  participantsSuspended: "Работа участников временно приостановлена",
  pluginUnavailable: "Модуль проверяющей системы недоступен",
  problemDeadlinePassed: "Срок сдачи задачи истёк",
  problemUnavailable: "Задача недоступна",
  rateExceeded: "Превышена частота запросов",
  registrationIncomplete: "Регистрация не завершена",
  reportMissing: "Протокол проверки не найден",
  reportUnavailable: "Протокол проверки недоступен",
  reportViewingDisabled: "Просмотр протокола отключён",
  serviceUnavailable: "Сервис временно недоступен",
  sourceMissing: "Исходный код не найден",
  sourceUnavailable: "Исходный код недоступен",
  sourceViewingDisabled: "Просмотр исходного кода отключён",
  submissionQuotaExceeded: "Квота на посылки исчерпана",
  testMissing: "Тест не найден",
  testUnavailable: "Сведения о тесте недоступны",
  tooManyAttempts: "Лимит попыток по задаче исчерпан",
  unknownLogin: "Пользователь с таким логином не найден",
};

export function reasonTitle(
  reason: ProviderErrorReason,
  kind: ProviderErrorKind,
): string | undefined {
  if (reason === "accessDenied" && kind === "invalidCredentials") {
    return "Сервер отказал во входе";
  }
  return Object.hasOwn(REASON_TITLES, reason) ? REASON_TITLES[reason] : undefined;
}
