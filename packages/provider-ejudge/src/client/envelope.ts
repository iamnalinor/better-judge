import { z } from "zod";

import { providerError, type ProviderErrorKind } from "@better-judge/contract";

import { inertHtml } from "./inert-html.ts";
import { decode, malformed } from "./validation.ts";

// Numeric fallback follows https://github.com/blackav/ejudge/blob/v3.10.3/include/ejudge/new_server_proto.h
// and https://github.com/blackav/ejudge/blob/v3.14.0/include/ejudge/new_server_proto.h
const reasons: readonly (readonly [
  number,
  string,
  Exclude<ProviderErrorKind, "submitOutcomeUnknown">,
  string,
])[] = [
  [18, "ERR_INV_USER_LOGIN", "invalidCredentials", "Некорректный логин"],
  [
    19,
    "ERR_USER_LOGIN_NONEXISTANT",
    "invalidCredentials",
    "Пользователь с таким логином не найден",
  ],
  [25, "ERR_CONTEST_ALREADY_FINISHED", "contestNotRunning", "Контест уже завершён"],
  [29, "ERR_PERMISSION_DENIED", "forbidden", "Доступ запрещён"],
  [30, "ERR_CONTEST_NOT_STARTED", "contestNotRunning", "Контест ещё не начался"],
  [37, "ERR_LANG_DISABLED", "forbidden", "Этот язык отключён в контесте"],
  [38, "ERR_LANG_NOT_AVAIL_FOR_PROBLEM", "forbidden", "Этот язык недоступен для задачи"],
  [39, "ERR_LANG_DISABLED_FOR_PROBLEM", "forbidden", "Этот язык отключён для задачи"],
  [52, "ERR_INV_CLAR_ID", "notFound", "Сообщение не найдено"],
  [60, "ERR_INV_PROB_ID", "notFound", "Неверный идентификатор задачи"],
  [61, "ERR_SOURCE_UNAVAILABLE", "protocol", "Исходный код недоступен"],
  [62, "ERR_SOURCE_NONEXISTANT", "notFound", "Исходный код не найден"],
  [63, "ERR_INV_LANG_ID", "notFound", "Неверный идентификатор языка"],
  [70, "ERR_INV_RUN_ID", "notFound", "Неверный идентификатор посылки"],
  [77, "ERR_CLIENTS_SUSPENDED", "forbidden", "Работа участников временно приостановлена"],
  [78, "ERR_RUN_QUOTA_EXCEEDED", "forbidden", "Квота на посылки исчерпана"],
  [79, "ERR_PROB_UNAVAILABLE", "forbidden", "Задача недоступна"],
  [80, "ERR_PROB_DEADLINE_EXPIRED", "forbidden", "Срок сдачи задачи истёк"],
  [81, "ERR_VARIANT_UNASSIGNED", "forbidden", "Вам ещё не назначили вариант задачи"],
  [82, "ERR_DUPLICATE_SUBMIT", "protocol", "Такое решение уже отправлено"],
  [87, "ERR_SOURCE_VIEW_DISABLED", "forbidden", "Просмотр исходного кода отключён"],
  [88, "ERR_REPORT_UNAVAILABLE", "protocol", "Протокол проверки недоступен"],
  [89, "ERR_REPORT_VIEW_DISABLED", "forbidden", "Просмотр протокола отключён"],
  [90, "ERR_REPORT_NONEXISTANT", "notFound", "Протокол проверки не найден"],
  [91, "ERR_TEST_NONEXISTANT", "notFound", "Тест не найден"],
  [94, "ERR_TEST_UNAVAILABLE", "forbidden", "Сведения о тесте недоступны"],
  [95, "ERR_INV_VARIANT", "protocol", "Проверяющая система отклонила вариант задачи"],
  [104, "ERR_INV_PARAM", "protocol", "Сервер отклонил параметр запроса"],
  [113, "ERR_SUBMIT_EMPTY", "protocol", "Решение пустое"],
  [119, "ERR_FILE_UNSPECIFIED", "protocol", "Выберите файл с исходным кодом"],
  [124, "ERR_INV_CONTEST_ID", "notFound", "Неверный идентификатор контеста"],
  [126, "ERR_USERLIST_SERVER_DOWN", "protocol", "Сервис учётных записей недоступен"],
  [141, "ERR_PLUGIN_NOT_AVAIL", "protocol", "Модуль проверяющей системы недоступен"],
  [145, "ERR_DATABASE_FAILED", "protocol", "Ошибка базы данных проверяющей системы"],
  [147, "ERR_PROB_TOO_MANY_ATTEMPTS", "forbidden", "Лимит попыток по задаче исчерпан"],
  [148, "ERR_INV_SESSION", "sessionExpired", "Сессия недействительна"],
  [149, "ERR_REGISTRATION_INCOMPLETE", "forbidden", "Регистрация не завершена"],
  [150, "ERR_SERVICE_NOT_AVAILABLE", "protocol", "Сервис временно недоступен"],
  [151, "ERR_DISQUALIFIED", "forbidden", "Участник дисквалифицирован"],
  [153, "ERR_CNTS_UNAVAILABLE", "protocol", "Контест недоступен"],
  [154, "ERR_OPERATION_FAILED", "protocol", "eJudge не удалось выполнить запрос"],
  [157, "ERR_RATE_EXCEEDED", "rateLimited", "Превышена частота запросов"],
  [158, "ERR_INV_SUBMIT_ID", "notFound", "Неверный идентификатор отправки"],
];
const failure = z
  .object({
    symbol: z.string().optional(),
    num: z.int().optional(),
    message: z.unknown().optional(),
  })
  .loose();
function rejectUnmapped(
  error: z.infer<typeof failure>,
  {
    requiresJudgeRejection,
    diagnostic,
    onValidated,
  }: {
    readonly requiresJudgeRejection: boolean;
    readonly diagnostic: string | undefined;
    readonly onValidated: (() => void) | undefined;
  },
): never {
  // During an ambiguous submission, an unmapped number could be a gateway's error code.
  if (
    (requiresJudgeRejection || error.num === undefined) &&
    !/^ERR_[A-Z0-9_]+$/u.test(error.symbol ?? "")
  ) {
    throw malformed();
  }
  onValidated?.();
  // A server-controlled symbol can contain request data. Only publish known symbols or a numeric code.
  const detail =
    diagnostic === undefined && error.num === undefined
      ? undefined
      : {
          ...(error.num !== undefined && { reason: String(error.num) }),
          ...(diagnostic !== undefined && { uiDiagnostic: diagnostic }),
        };
  throw providerError({ kind: "protocol", retryable: false }, "judge rejected request", detail);
}

function assertJudgeRejection(error: z.infer<typeof failure>, expectedNum?: number): void {
  const hasPair =
    error.num !== undefined && error.symbol !== undefined && /^ERR_[A-Z0-9_]+$/u.test(error.symbol);
  if (!hasPair || (expectedNum !== undefined && expectedNum !== error.num)) {
    throw malformed();
  }
}

// Logout errors can echo earlier credentials; submit-run source echoes are scrubbed in the client.
function judgeDiagnostic(action: string, message: unknown): string | undefined {
  return typeof message === "string" && action !== "logout" ? message : undefined;
}

function reject(
  value: unknown,
  action: string,
  options: {
    readonly requiresJudgeRejection?: boolean;
    readonly onValidated?: () => void;
  } = {},
): never {
  const { requiresJudgeRejection = false, onValidated } = options;
  const error = decode(failure, value);
  if (requiresJudgeRejection) {
    assertJudgeRejection(error);
  }
  const diagnostic = judgeDiagnostic(action, error.message);
  const row = reasons.find(([num, symbol]) =>
    error.symbol === undefined ? num === error.num : symbol === error.symbol,
  );
  if (row === undefined) {
    rejectUnmapped(error, { requiresJudgeRejection, diagnostic, onValidated });
  }
  if (requiresJudgeRejection) {
    assertJudgeRejection(error, row[0]);
  }
  onValidated?.();
  const isDeniedLogin = action === "login-json" && row[1] === "ERR_PERMISSION_DENIED";
  throw providerError(
    { kind: isDeniedLogin ? "invalidCredentials" : row[2], retryable: false },
    "judge rejected request",
    {
      reason: row[1],
      code: row[1],
      userMessage: isDeniedLogin ? "Сервер отказал во входе" : row[3],
      ...(diagnostic !== undefined && { uiDiagnostic: diagnostic }),
    },
  );
}
const envelope = z
  .object({
    ok: z.boolean(),
    server_time: z.number().optional(),
    action: z.string().optional(),
    result: z.unknown().optional(),
    error: z.unknown().optional(),
  })
  .loose();
export type Reply = {
  readonly result: unknown;
  readonly action?: string | undefined;
  readonly server_time?: number | undefined;
};
const LEGACY_INVALID_SESSION = /<title>[^<]*Error: Invalid session\s*<\/title>/iu;

function hasPasswordChangeForm(text: string): boolean {
  return [...inertHtml(text).querySelectorAll("form")].some((form) =>
    [
      "input[type=password][name=oldpasswd]",
      "input[type=password][name=newpasswd1]",
      "input[type=password][name=newpasswd2]",
    ].every((selector) => form.querySelector(selector) !== null),
  );
}

export function checkPasswordChangePage(text: string): void {
  if (text.includes("newpasswd1") && /<form\b/iu.test(text) && hasPasswordChangeForm(text)) {
    throw providerError({ kind: "forbidden", retryable: false }, "password change required", {
      reason: "PASSWORD_CHANGE_REQUIRED",
      userMessage: "Смените пароль на сайте eJudge, затем вернитесь в Better Judge.",
    });
  }
}

export function checkLoginPage(text: string, isBareFile = false): void {
  if (LEGACY_INVALID_SESSION.test(text)) {
    throw providerError({ kind: "sessionExpired", retryable: false }, "invalid session");
  }
  checkPasswordChangePage(text);
  if (!/<input\s[^>]*?\btype\s*=\s*["']?password\b/iu.test(text) || !/<form\b/iu.test(text)) {
    return;
  }
  // A standalone HTML attachment may contain an unrelated password input.
  if (
    isBareFile &&
    [...inertHtml(text).querySelectorAll("form")].every(
      (form) =>
        form.querySelector("input[name=login]") === null ||
        form.querySelector("input[type=password][name=password]") === null,
    )
  ) {
    return;
  }
  throw providerError({ kind: "sessionExpired", retryable: false }, "login form");
}

function parseOptionalEnvelope(text: string): undefined | z.infer<typeof envelope> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = envelope.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** Recognizes a CGI error envelope without claiming ordinary JSON file contents. */
export function checkJsonError(text: string, action: string): void {
  const data = parseOptionalEnvelope(text);
  if (
    data !== undefined &&
    !data.ok &&
    data.server_time !== undefined &&
    data.error !== undefined
  ) {
    reject(data.error, action);
  }
}

const isJudgeErrorShape = (value: unknown): boolean => {
  const parsed = failure.safeParse(value);
  if (!parsed.success) {
    return false;
  }
  const { symbol, num } = parsed.data;
  return (
    (symbol !== undefined && /^ERR_[A-Z0-9_]+$/u.test(symbol)) ||
    (num !== undefined && reasons.some(([known]) => known === num))
  );
};

/**
Recognizes a CGI error envelope in an ambiguous JSON download without claiming ordinary JSON files
or gateway error bodies. Returns `"okEnvelope"` if the body is an unexpected `ok: true` CGI envelope.
*/
export function checkDownloadJson(text: string, action: string): "okEnvelope" | undefined {
  const data = parseOptionalEnvelope(text);
  if (data === undefined || (data.action !== undefined && data.action !== action)) {
    return undefined;
  }
  const { ok, server_time: serverTime, error, result } = data;
  if (!ok && error !== undefined && (serverTime !== undefined || isJudgeErrorShape(error))) {
    reject(error, action);
  }
  if (ok && (serverTime !== undefined || data.action === action || result !== undefined)) {
    return "okEnvelope";
  }
  return undefined;
}

type UnwrapOptions =
  | boolean
  | {
      readonly requiresJudgeRejection?: boolean;
      readonly onServerTime?: (serverTimeMs: number) => void;
    };

function parseUnwrapOptions(options: UnwrapOptions) {
  return typeof options === "boolean"
    ? { requiresJudgeRejection: options, onServerTime: undefined }
    : {
        requiresJudgeRejection: options.requiresJudgeRejection ?? false,
        onServerTime: options.onServerTime,
      };
}

function reportServerTime(
  serverTime: number | undefined,
  onServerTime: ((serverTimeMs: number) => void) | undefined,
): void {
  if (serverTime !== undefined && Number.isFinite(serverTime)) {
    onServerTime?.(serverTime * 1000);
  }
}

export function unwrap(text: string, action: string, options: UnwrapOptions = false): Reply {
  const { requiresJudgeRejection, onServerTime } = parseUnwrapOptions(options);
  if (text.trimStart().startsWith("<")) {
    checkLoginPage(text);
    throw malformed();
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw malformed();
  }
  const parsed = decode(envelope, value);
  if (parsed.action !== undefined && parsed.action !== action) {
    throw malformed();
  }
  const onValidated = () => {
    reportServerTime(parsed.server_time, onServerTime);
  };
  if (!parsed.ok) {
    if (requiresJudgeRejection && parsed.server_time === undefined) {
      throw malformed();
    }
    reject(parsed.error, action, { requiresJudgeRejection, onValidated });
  }
  onValidated();
  return { result: parsed.result, action: parsed.action, server_time: parsed.server_time };
}
