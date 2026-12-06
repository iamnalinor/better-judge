import { z } from "zod";

import { providerError, type ProviderErrorKind } from "@better-judge/contract";

import { decode, malformed } from "./validation.ts";

// Numeric fallback follows https://github.com/blackav/ejudge/blob/v3.10.3/include/ejudge/new_server_proto.h
// and https://github.com/blackav/ejudge/blob/v3.14.0/include/ejudge/new_server_proto.h
const reasons: readonly (readonly [
  number,
  string,
  Exclude<ProviderErrorKind, "submitOutcomeUnknown">,
])[] = [
  [18, "ERR_INV_USER_LOGIN", "invalidCredentials"],
  [19, "ERR_USER_LOGIN_NONEXISTANT", "invalidCredentials"],
  [25, "ERR_CONTEST_ALREADY_FINISHED", "contestNotRunning"],
  [29, "ERR_PERMISSION_DENIED", "forbidden"],
  [30, "ERR_CONTEST_NOT_STARTED", "contestNotRunning"],
  [37, "ERR_LANG_DISABLED", "forbidden"],
  [38, "ERR_LANG_NOT_AVAIL_FOR_PROBLEM", "forbidden"],
  [39, "ERR_LANG_DISABLED_FOR_PROBLEM", "forbidden"],
  [60, "ERR_INV_PROB_ID", "notFound"],
  [61, "ERR_SOURCE_UNAVAILABLE", "protocol"],
  [62, "ERR_SOURCE_NONEXISTANT", "notFound"],
  [63, "ERR_INV_LANG_ID", "notFound"],
  [70, "ERR_INV_RUN_ID", "notFound"],
  [77, "ERR_CLIENTS_SUSPENDED", "forbidden"],
  [78, "ERR_RUN_QUOTA_EXCEEDED", "forbidden"],
  [79, "ERR_PROB_UNAVAILABLE", "forbidden"],
  [80, "ERR_PROB_DEADLINE_EXPIRED", "forbidden"],
  [82, "ERR_DUPLICATE_SUBMIT", "protocol"],
  [87, "ERR_SOURCE_VIEW_DISABLED", "forbidden"],
  [88, "ERR_REPORT_UNAVAILABLE", "protocol"],
  [89, "ERR_REPORT_VIEW_DISABLED", "forbidden"],
  [90, "ERR_REPORT_NONEXISTANT", "notFound"],
  [91, "ERR_TEST_NONEXISTANT", "notFound"],
  [94, "ERR_TEST_UNAVAILABLE", "forbidden"],
  [104, "ERR_INV_PARAM", "protocol"],
  [124, "ERR_INV_CONTEST_ID", "notFound"],
  [126, "ERR_USERLIST_SERVER_DOWN", "protocol"],
  [141, "ERR_PLUGIN_NOT_AVAIL", "protocol"],
  [145, "ERR_DATABASE_FAILED", "protocol"],
  [147, "ERR_PROB_TOO_MANY_ATTEMPTS", "forbidden"],
  [148, "ERR_INV_SESSION", "sessionExpired"],
  [149, "ERR_REGISTRATION_INCOMPLETE", "forbidden"],
  [150, "ERR_SERVICE_NOT_AVAILABLE", "protocol"],
  [151, "ERR_DISQUALIFIED", "forbidden"],
  [153, "ERR_CNTS_UNAVAILABLE", "protocol"],
  [157, "ERR_RATE_EXCEEDED", "rateLimited"],
  [158, "ERR_INV_SUBMIT_ID", "notFound"],
];
const failure = z.object({ symbol: z.string().optional(), num: z.int().optional() }).loose();
function reject(value: unknown, action: string): never {
  const error = decode(failure, value);
  const row = reasons.find(([num, symbol]) =>
    error.symbol === undefined ? num === error.num : symbol === error.symbol,
  );
  const kind =
    action === "login-json" && row?.[1] === "ERR_PERMISSION_DENIED"
      ? "invalidCredentials"
      : (row?.[2] ?? "protocol");
  throw providerError(
    { kind, retryable: false },
    "judge rejected request",
    row === undefined ? undefined : { reason: row[1] },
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
export function checkLoginPage(text: string): void {
  if (/<input\s[^>]*?\btype\s*=\s*["']?password\b/iu.test(text) && /<form\b/iu.test(text)) {
    throw providerError({ kind: "sessionExpired", retryable: false }, "login form");
  }
}
export function unwrap(text: string, action: string): Reply {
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
  if (!parsed.ok) {
    reject(parsed.error, action);
  }
  if (parsed.action !== undefined && parsed.action !== action) {
    throw malformed();
  }
  return { result: parsed.result, action: parsed.action, server_time: parsed.server_time };
}
