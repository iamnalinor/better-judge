import { expect, it } from "vitest";

import {
  isProviderError,
  providerError,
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
    userMessage: "Доступ запрещён",
  });
  const withoutReason = providerError({ kind: "notFound", retryable: false }, null);
  expect(isProviderError(withReason)).toBe(true);
  expect(withReason.userMessage).toBe("Доступ запрещён");
  expect(isProviderError(withoutReason)).toBe(true);
});

it.each([42, null, { code: "accessDenied" }])(
  "rejects a non-string userMessage: %j",
  (userMessage) => {
    const error = Object.assign(providerError({ kind: "forbidden", retryable: false }, null), {
      userMessage,
    });
    expect(isProviderError(error)).toBe(false);
  },
);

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
