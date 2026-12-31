import { z } from "zod";

import { type ProviderError, providerError } from "@better-judge/contract";

import { inertHtml } from "./inert-html.ts";
import { type JudgeReason, judgeReasons } from "./judge-reasons.ts";
import { safeDiagnosticMessage } from "./server-message.ts";
import { decode, malformed } from "./validation.ts";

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

// Logout errors can echo earlier credentials. The client scrubs submitted text from diagnostics.
function judgeDiagnostic(action: string, message: unknown): string | undefined {
  return action === "logout" ? undefined : safeDiagnosticMessage(message);
}

function knownRejection(
  [, code, kind, notice]: JudgeReason,
  action: string,
  diagnostic: string | undefined,
): ProviderError {
  const isDeniedLogin = action === "login-json" && code === "ERR_PERMISSION_DENIED";
  return providerError(
    { kind: isDeniedLogin ? "invalidCredentials" : kind, retryable: false },
    "judge rejected request",
    {
      reason: code,
      code,
      ...(notice !== undefined && {
        notice: isDeniedLogin ? "loginDenied" : notice,
      }),
      ...(diagnostic !== undefined && { uiDiagnostic: diagnostic }),
    },
  );
}

function reject(
  value: unknown,
  action: string,
  {
    requiresJudgeRejection = false,
    onValidated,
  }: {
    readonly requiresJudgeRejection?: boolean;
    readonly onValidated?: () => void;
  } = {},
): never {
  const error = decode(failure, value);
  if (requiresJudgeRejection) {
    assertJudgeRejection(error);
  }
  const diagnostic = judgeDiagnostic(action, error.message);
  const row = judgeReasons.find(([num, symbol]) =>
    error.symbol === undefined ? num === error.num : symbol === error.symbol,
  );
  if (row === undefined) {
    rejectUnmapped(error, { requiresJudgeRejection, diagnostic, onValidated });
  }
  if (requiresJudgeRejection) {
    assertJudgeRejection(error, row[0]);
  }
  onValidated?.();
  throw knownRejection(row, action, diagnostic);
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
const LEGACY_INVALID_SESSION =
  /<title\b[^>]*>[^<]*(?:error|ошибка)\s*:\s*(?:invalid session|неверный идентификатор сессии|неверная сессия|неверный сеанс|недействительная сессия|недействительный сеанс|сессия недействительна)\.?\s*<\/title>/iu;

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
      notice: "changePassword",
    });
  }
}

export function checkLoginPage(text: string, isBareFile = false): void {
  if (LEGACY_INVALID_SESSION.test(text.replaceAll(/\s+/gu, " "))) {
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
    (num !== undefined && judgeReasons.some(([known]) => known === num))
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
  if (ok) {
    return [data.action, serverTime, result].some((field) => field !== undefined)
      ? "okEnvelope"
      : undefined;
  }
  if (error !== undefined && (serverTime !== undefined || isJudgeErrorShape(error))) {
    reject(error, action);
  }
  return undefined;
}

function reportServerTime(
  serverTime: number | undefined,
  onServerTime: ((serverTimeMs: number) => void) | undefined,
): void {
  if (serverTime !== undefined && Number.isFinite(serverTime)) {
    onServerTime?.(serverTime * 1000);
  }
}

function parseJson(text: string): unknown {
  if (text.trimStart().startsWith("<")) {
    checkLoginPage(text);
    throw malformed();
  }
  try {
    return JSON.parse(text);
  } catch {
    throw malformed();
  }
}

export function unwrap(
  text: string,
  action: string,
  {
    requiresJudgeRejection = false,
    onServerTime,
  }: {
    readonly requiresJudgeRejection?: boolean;
    readonly onServerTime?: (serverTimeMs: number) => void;
  } = {},
): Reply {
  const parsed = decode(envelope, parseJson(text));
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
