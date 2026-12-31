import { expect, it } from "vitest";

import {
  formatFailureLine,
  isProviderError,
  isProviderNotice,
  providerError,
  providerFailureForUi,
  redactDiagnosticSecrets,
  redactStderrSecrets,
} from "@better-judge/contract";

it("keeps request secrets out of the visible message and serialized metadata", () => {
  const cause = new Error("sensitive URL and password");
  const failure = providerError({ kind: "forbidden", retryable: false }, cause, {
    httpStatus: 403,
  });
  expect(isProviderError(failure)).toBe(true);
  expect(failure.cause).toBe(cause);
  expect(failure.message).toBe("forbidden (HTTP 403)");
  expect(JSON.stringify(failure)).not.toContain(cause.message);
});

it("shows the judge's rejection code while keeping the request in the cause", () => {
  const cause = new Error("sensitive request data");
  const failure = providerError({ kind: "forbidden", retryable: false }, cause, {
    reason: "QUOTA_EXCEEDED",
  });
  expect(failure.message).toBe("forbidden (QUOTA_EXCEEDED)");
  expect(JSON.stringify(failure)).not.toContain(cause.message);
});

it("requires a known kind, a cause and consistent retry semantics", () => {
  const failure = providerError({ kind: "submitOutcomeUnknown", retryable: false }, undefined);
  const missingCause = Object.assign(new Error("timeout"), { kind: "timeout", retryable: true });
  const uncertain = Object.assign(new Error("unknown submission", { cause: null }), {
    kind: "submitOutcomeUnknown",
    retryable: true,
  });
  const unknown = Object.assign(new Error("new kind", { cause: null }), {
    kind: "other",
    retryable: false,
  });
  expect(isProviderError(failure)).toBe(true);
  expect(isProviderError(missingCause)).toBe(false);
  expect(isProviderError(uncertain)).toBe(false);
  expect(isProviderError(unknown)).toBe(false);
  expect(isProviderError(null)).toBe(false);
});

it("accepts provider display copy and errors without it", () => {
  const withReason = providerError({ kind: "forbidden", retryable: false }, null, {
    reason: "ERR_PERMISSION_DENIED",
    notice: "forbidden",
  });
  const withoutReason = providerError({ kind: "notFound", retryable: false }, null);
  expect(isProviderError(withReason)).toBe(true);
  expect(withReason.notice).toBe("forbidden");
  expect(isProviderError(withoutReason)).toBe(true);
});

it.each([42, null, { code: "accessDenied" }])("rejects a malformed notice: %j", (notice) => {
  const error = Object.assign(providerError({ kind: "forbidden", retryable: false }, null), {
    notice,
  });
  expect(isProviderError(error)).toBe(false);
});

it("reads the technical line as one sentence and drops empty specifics", () => {
  expect(formatFailureLine({ head: "HTTP 403" })).toBe("HTTP 403");
  expect(
    formatFailureLine({
      head: "HTTP 403",
      request: "https://judge.example/cgi-bin/new-register",
      operation: "login-json",
      details: [undefined, "", "timeout"],
    }),
  ).toBe("HTTP 403 on https://judge.example/cgi-bin/new-register by login-json, timeout");
  expect(formatFailureLine({ head: "TypeError: Failed to fetch", request: "GET /contests/" })).toBe(
    "TypeError: Failed to fetch on GET /contests/",
  );
});

it("keeps a lexer's token in local output and hides a long or labelled one", () => {
  const stderr = [
    "unexpected token: '+' at line 8",
    "token=PLUS line=8",
    "token=T_IDENTIFIER",
    "token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc",
    `token="0123456789abcdef0123456789abcdef"`,
    "access_token=fixture-access",
    "SID=fixture-session",
    "https://fixture.invalid/?token=fixture-url&line=8",
  ].join("\n");
  expect(redactStderrSecrets(stderr)).toBe(
    [
      "unexpected token: '+' at line 8",
      "token=PLUS line=8",
      "token=T_IDENTIFIER",
      "token=[скрыто]",
      "token=[скрыто]",
      "access_token=[скрыто]",
      "SID=[скрыто]",
      "https://fixture.invalid/?token=[скрыто]&line=8",
    ].join("\n"),
  );
});

it("takes a hidden credential out of the text together with its separator", () => {
  // The separator before a credential goes with it, as does the line it filled alone.
  expect(redactDiagnosticSecrets("TypeError: Gateway reset; password=s3cret; SID=abc")).toBe(
    "TypeError: Gateway reset",
  );
  expect(
    redactDiagnosticSecrets(
      "Unexpected gateway response\nAuthorization: Bearer abc\nRequest trace 42",
    ),
  ).toBe("Unexpected gateway response\nRequest trace 42");
  expect(redactDiagnosticSecrets("SID=abc")).toBe("");
  // A credential that starts the text takes the separator after it.
  expect(redactDiagnosticSecrets("password=s3cret; retry=5")).toBe("retry=5");
  expect(redactDiagnosticSecrets("password=s3cret; token=abc")).toBe("");
  // An ordinary code is not a credential: it stays unless sign-in already hid it.
  expect(redactDiagnosticSecrets("password=s3cret; code=5")).toBe("code=5");
  expect(redactDiagnosticSecrets("token=abc; code=[скрыто]")).toBe("");
  // A URL keeps its address; only the credential in it is hidden.
  expect(redactDiagnosticSecrets("GET https://user:s3cret@judge.example/x?a=1&token=abc")).toBe(
    "GET https://[скрыто]@judge.example/x?a=1",
  );
  // What is not a labelled credential is not touched.
  expect(redactDiagnosticSecrets("Пароль s3cret не подошёл")).toBe("Пароль s3cret не подошёл");
  expect(redactDiagnosticSecrets("x password=s3cret y")).toBe("x password=[скрыто] y");
  // Raw header values redact to end-of-line so unlabelled tokens cannot leak; already-redacted headers stay idempotent.
  expect(
    redactDiagnosticSecrets(
      "header Cookie: sid=abc · PHPSESSID=leak) on https://judge.example/hse/ by hse-catalog",
    ),
  ).toBe("header Cookie: [скрыто]");
  expect(
    redactDiagnosticSecrets(
      "offline (Cookie: [скрыто] · Authorization: [скрыто]) on https://judge.example/hse/ by hse-catalog",
    ),
  ).toBe(
    "offline (Cookie: [скрыто] · Authorization: [скрыто]) on https://judge.example/hse/ by hse-catalog",
  );
});

it.each([
  "api_token=FAKE",
  "sessionToken=FAKE",
  "csrf-token: FAKE",
  "Cookie=auth=FAKE; other=FAKE",
  "Authorization=Basic FAKE",
  '"accessToken":"FAKE"',
  "newpasswd1=FAKE",
  "user_password=FAKE",
  "hsechatSessionToken=FAKE",
  "hse_allowance=FAKE",
  "Пароль: FAKE",
  "токен=FAKE",
])("hides the credential in %s and keeps the reason", (credential) => {
  const once = redactDiagnosticSecrets(`Socket closed · ${credential}`);
  expect(once).toMatch(/^Socket closed/u);
  expect(once).not.toContain("FAKE");
  expect(redactDiagnosticSecrets(once)).toBe(once);
});

it.each([
  '{"EJSID":"0123456789abcdef',
  '"password":"hunter2',
  "password='abc def",
  '"accessToken":"eyJhbGciOi.MK',
])("hides a quoted credential cut before its closing quote in %s", (credential) => {
  const hidden = redactDiagnosticSecrets(`Socket closed · ${credential}`);
  expect(hidden).toMatch(/^Socket closed/u);
  expect(hidden).not.toMatch(/0123456789abcdef|hunter2|abc|def|eyJhbGciOi/u);
});

it.each([
  "Неверный логин или пароль: unexpected end of JSON input",
  "Invalid login or password: connection reset",
])("keeps the cause of a refused sign-in in %s", (text) => {
  expect(redactDiagnosticSecrets(text)).toBe(text);
});

it.each(["Ваш пароль: FAKE", "Введите пароль: FAKE", "login=ivan password=FAKE"])(
  "still hides a credential named inside a sentence in %s",
  (text) => {
    expect(redactDiagnosticSecrets(text)).not.toContain("FAKE");
  },
);

it("keeps ordinary words that only contain a credential name", () => {
  for (const text of ["inside=3", "беспароль=3", "mytoken=3", "cookies=3", "mycookie=3"]) {
    expect(redactDiagnosticSecrets(text)).toBe(text);
  }
});

it("carries the server's retry moment into the error shown for recovery", () => {
  const retryAt = Date.now() + 30_000;
  const error = Object.assign(
    providerError({ kind: "rateLimited", retryable: false }, null, {
      requestDiagnostic: {
        operation: "standings",
        resource: "https://judge.example/cgi-bin/client",
        status: 429,
      },
    }),
    { httpStatus: 429, retryAfterMs: 30_000, retryAt },
  );
  const shown = providerFailureForUi(error);
  expect(shown).not.toBe(error);
  expect(shown).toMatchObject({
    kind: "rateLimited",
    httpStatus: 429,
    requestDiagnostic: { status: 429 },
    retryAfterMs: 30_000,
    retryAt,
  });
});

it("supports custom English redaction masks across stderr and diagnostics", () => {
  const stderr =
    "https://user:pass@judge.test/?token=secret12345678901234\nAuthorization: Bearer topsecret\nSID=abc token=PLUS token=0123456789abcdef";
  const redactedStderr = redactStderrSecrets(stderr, "[redacted]");
  expect(redactedStderr).toBe(
    "https://[redacted]@judge.test/?token=[redacted]\nAuthorization: [redacted]\nSID=[redacted] token=PLUS token=[redacted]",
  );
  expect(
    redactDiagnosticSecrets(
      "Incorrect username or password: HTTP 403; Cookie: [redacted]; code=[redacted]",
      "[redacted]",
    ),
  ).toBe("Incorrect username or password: HTTP 403");
  expect(
    redactDiagnosticSecrets(
      "offline (Cookie: [redacted] · Authorization: [redacted]) on https://judge.example/",
      "[redacted]",
    ),
  ).toBe("offline (Cookie: [redacted] · Authorization: [redacted]) on https://judge.example/");
  expect(
    redactDiagnosticSecrets("header Cookie: [redacted]; PHPSESSID=fixture-private", "[redacted]"),
  ).toBe("header Cookie: [redacted]");
  expect(redactDiagnosticSecrets("header Cookie: [скрыто]; PHPSESSID=fixture-private")).toBe(
    "header Cookie: [скрыто]",
  );
  expect(redactStderrSecrets("Cookie: [redacted]; PHPSESSID=fixture-private", "[redacted]")).toBe(
    "Cookie: [redacted]",
  );
  expect(redactStderrSecrets("Cookie: [скрыто]; PHPSESSID=fixture-private")).toBe(
    "Cookie: [скрыто]",
  );
});

it("strips untrusted extra properties when redacting asset notices for UI", () => {
  const maliciousIssue = Object.assign(
    { key: "assetFetch" as const },
    {
      secret: "fixture-private",
      status: 0,
    },
  );
  const maliciousNotice = Object.assign(
    { key: "asset" as const, file: "pyodide.wasm", issue: maliciousIssue },
    { extraSecret: "fixture-private" },
  );
  const error = providerError({ kind: "offline", retryable: true }, null, {
    notice: maliciousNotice,
  });
  const safe = providerFailureForUi(error, "fixture-private");
  expect(safe.notice).toEqual({
    key: "asset",
    file: "pyodide.wasm",
    issue: { key: "assetFetch" },
  });
  expect(JSON.stringify(safe)).not.toContain("fixture-private");
});

it("validates string, host, and asset provider notices", () => {
  expect(isProviderNotice("loginDenied")).toBe(true);
  expect(isProviderNotice("notARealNoticeKey")).toBe(false);
  expect(isProviderNotice({ key: "allowHost", host: "judge.example" })).toBe(true);
  expect(isProviderNotice({ key: "allowHost", host: 123 })).toBe(false);
  expect(
    isProviderNotice({
      key: "asset",
      file: "pyodide.wasm",
      issue: { key: "assetHttp", status: 500 },
    }),
  ).toBe(true);
  expect(
    isProviderNotice({
      key: "asset",
      file: "manifest.json",
      issue: { key: "assetMissing", files: "a.wasm" },
    }),
  ).toBe(true);
  expect(
    isProviderNotice({ key: "asset", file: "pyodide.wasm", issue: { key: "assetHttp" } }),
  ).toBe(false);
  expect(
    isProviderNotice({ key: "asset", file: "pyodide.wasm", issue: { key: "unknownAssetIssue" } }),
  ).toBe(false);
});
