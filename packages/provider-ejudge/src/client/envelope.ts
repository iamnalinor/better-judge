import { z } from "zod";

import {
  providerError,
  type ProviderErrorKind,
  type ProviderErrorReason,
} from "@better-judge/contract";

import { decode, malformed } from "./validation.ts";

// Numeric fallback follows https://github.com/blackav/ejudge/blob/v3.10.3/include/ejudge/new_server_proto.h
// and https://github.com/blackav/ejudge/blob/v3.14.0/include/ejudge/new_server_proto.h
const reasons: readonly (readonly [
  number,
  string,
  Exclude<ProviderErrorKind, "submitOutcomeUnknown">,
  ProviderErrorReason,
])[] = [
  [18, "ERR_INV_USER_LOGIN", "invalidCredentials", "invalidLogin"],
  [19, "ERR_USER_LOGIN_NONEXISTANT", "invalidCredentials", "unknownLogin"],
  [25, "ERR_CONTEST_ALREADY_FINISHED", "contestNotRunning", "contestFinished"],
  [29, "ERR_PERMISSION_DENIED", "forbidden", "accessDenied"],
  [30, "ERR_CONTEST_NOT_STARTED", "contestNotRunning", "contestNotStarted"],
  [37, "ERR_LANG_DISABLED", "forbidden", "languageDisabled"],
  [38, "ERR_LANG_NOT_AVAIL_FOR_PROBLEM", "forbidden", "languageUnavailable"],
  [39, "ERR_LANG_DISABLED_FOR_PROBLEM", "forbidden", "languageDisabledForProblem"],
  [60, "ERR_INV_PROB_ID", "notFound", "invalidProblemId"],
  [61, "ERR_SOURCE_UNAVAILABLE", "protocol", "sourceUnavailable"],
  [62, "ERR_SOURCE_NONEXISTANT", "notFound", "sourceMissing"],
  [63, "ERR_INV_LANG_ID", "notFound", "invalidLanguageId"],
  [70, "ERR_INV_RUN_ID", "notFound", "invalidRunId"],
  [77, "ERR_CLIENTS_SUSPENDED", "forbidden", "participantsSuspended"],
  [78, "ERR_RUN_QUOTA_EXCEEDED", "forbidden", "submissionQuotaExceeded"],
  [79, "ERR_PROB_UNAVAILABLE", "forbidden", "problemUnavailable"],
  [80, "ERR_PROB_DEADLINE_EXPIRED", "forbidden", "problemDeadlinePassed"],
  [82, "ERR_DUPLICATE_SUBMIT", "protocol", "duplicateSubmission"],
  [87, "ERR_SOURCE_VIEW_DISABLED", "forbidden", "sourceViewingDisabled"],
  [88, "ERR_REPORT_UNAVAILABLE", "protocol", "reportUnavailable"],
  [89, "ERR_REPORT_VIEW_DISABLED", "forbidden", "reportViewingDisabled"],
  [90, "ERR_REPORT_NONEXISTANT", "notFound", "reportMissing"],
  [91, "ERR_TEST_NONEXISTANT", "notFound", "testMissing"],
  [94, "ERR_TEST_UNAVAILABLE", "forbidden", "testUnavailable"],
  [104, "ERR_INV_PARAM", "protocol", "invalidParameter"],
  [124, "ERR_INV_CONTEST_ID", "notFound", "invalidContestId"],
  [126, "ERR_USERLIST_SERVER_DOWN", "protocol", "accountServiceUnavailable"],
  [141, "ERR_PLUGIN_NOT_AVAIL", "protocol", "pluginUnavailable"],
  [145, "ERR_DATABASE_FAILED", "protocol", "databaseFailure"],
  [147, "ERR_PROB_TOO_MANY_ATTEMPTS", "forbidden", "tooManyAttempts"],
  [148, "ERR_INV_SESSION", "sessionExpired", "invalidSession"],
  [149, "ERR_REGISTRATION_INCOMPLETE", "forbidden", "registrationIncomplete"],
  [150, "ERR_SERVICE_NOT_AVAILABLE", "protocol", "serviceUnavailable"],
  [151, "ERR_DISQUALIFIED", "forbidden", "disqualified"],
  [153, "ERR_CNTS_UNAVAILABLE", "protocol", "contestUnavailable"],
  [157, "ERR_RATE_EXCEEDED", "rateLimited", "rateExceeded"],
  [158, "ERR_INV_SUBMIT_ID", "notFound", "invalidSubmissionId"],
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
    row === undefined ? undefined : { reason: row[1], userReason: row[3] },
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

export function checkLoginPage(text: string): void {
  if (
    LEGACY_INVALID_SESSION.test(text) ||
    (/<input\s[^>]*?\btype\s*=\s*["']?password\b/iu.test(text) && /<form\b/iu.test(text))
  ) {
    throw providerError({ kind: "sessionExpired", retryable: false }, "login form");
  }
}
/** Recognizes a CGI error envelope without claiming ordinary JSON file contents. */
export function checkJsonError(text: string, action: string): void {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return;
  }
  const parsed = envelope.safeParse(value);
  if (
    parsed.success &&
    !parsed.data.ok &&
    parsed.data.server_time !== undefined &&
    parsed.data.error !== undefined
  ) {
    reject(parsed.data.error, action);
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
