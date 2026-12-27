// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import {
  isProviderError,
  languageId,
  problemId,
  providerError,
  type Transport,
} from "@better-judge/contract";

import { checkStatus, client } from "../src/client/ejudge-client.ts";
import { createEjudgeProvider } from "../src/index.ts";
import { disabledClars, disabledStandings } from "./legacy-fixtures.ts";

const instance = { origin: "https://judge.example", entryPath: "/cgi-bin/client" };
const ref = { instance, contestId: "1" };
const credentials = { login: "student", password: "example" };

function provider() {
  const send = vi.fn<Transport["send"]>();
  return { send, judge: createEjudgeProvider({ transport: { kind: "fetch", send } }) };
}

async function opened(loginCredentials = credentials) {
  const { judge, send } = provider();
  send.mockResolvedValueOnce(
    Response.json({
      ok: true,
      result: {
        SID: "01aa55aa77aa99aa",
        EJSID: "02bb55bb77bb99bb",
        user_id: 1,
        user_login: credentials.login,
        contest_id: 1,
      },
    }),
  );
  send.mockResolvedValueOnce(Response.json({ ok: true, result: { contest: { id: 1 } } }));
  // Session construction probes the standings and clarification pages; this stand has neither.
  send.mockImplementation(
    // eslint-disable-next-line @typescript-eslint/require-await -- The stand computes replies synchronously.
    async ({ body }) =>
      new Response(body?.get("action") === "standings" ? disabledStandings : disabledClars),
  );
  const session = await judge.login(ref, loginCredentials);
  send.mockClear();
  return { session, send };
}

describe("public provider retry policy", () => {
  it.each([
    ["offline", false, 1],
    ["timeout", false, 1],
    ["offline", true, 2],
    ["timeout", true, 2],
  ] as const)(
    "reads after %s with retryable=%s at most %i times",
    async (kind, retryable, calls) => {
      const { session, send } = await opened();
      send.mockRejectedValue(providerError({ kind, retryable }, undefined));
      await expect(session.status()).rejects.toMatchObject({ kind, retryable });
      expect(send).toHaveBeenCalledTimes(calls);
    },
  );

  it.each([
    { code: "transport_timeout", expected: "offline (transport_timeout)" },
    { timeoutMs: 5000, expected: "offline (5000 ms)" },
    { reason: "fixture-private-body", expected: "offline" },
    { reason: "fixture-private-body", httpStatus: 503, expected: "offline (HTTP 503)" },
  ])(
    "retains only the safe transport detail ($expected)",
    async ({ code, timeoutMs, reason, httpStatus, expected }) => {
      const { session, send } = await opened();
      const failure = providerError({ kind: "offline", retryable: false }, "fixture-private-body", {
        ...(code !== undefined && { code }),
        ...(timeoutMs !== undefined && { timeoutMs }),
        ...(reason !== undefined && { reason }),
        ...(httpStatus !== undefined && { httpStatus }),
      });
      send.mockRejectedValue(failure);
      await expect(session.status()).rejects.toMatchObject({
        kind: "offline",
        retryable: false,
        message: expected,
        cause: "transport failure",
      });
      expect(send).toHaveBeenCalledTimes(1);
    },
  );

  it("preserves an unfamiliar browser failure in the UI diagnostic after retry", async () => {
    const { session, send } = await opened();
    send.mockRejectedValue(new TypeError("Stream closed while reading status; SID=fixture-sid"));
    await expect(session.status()).rejects.toMatchObject({
      kind: "offline",
      retryable: true,
      message: "offline",
      cause: "transport failure",
      uiDiagnostic: "TypeError: Stream closed while reading status",
      requestDiagnostic: {
        operation: "contest-status-json",
        resource: "https://judge.example/cgi-bin/client",
      },
    });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("preserves an unrecognized judge message without exposing credentials or the response", async () => {
    const { judge, send } = provider();
    send.mockResolvedValueOnce(
      Response.json(
        {
          ok: false,
          error: {
            num: 987,
            symbol: "ERR_FIXTURE",
            message: "Unexpected key example; token=fixture-token; code=fixture-code",
          },
          other: "raw response fixture",
        },
        { status: 403 },
      ),
    );
    await expect(judge.login(ref, credentials)).rejects.toMatchObject({
      kind: "protocol",
      retryable: false,
      message: "protocol (987)",
      cause: "judge rejected request",
      // The credentials leave the browser's text entirely; the password that was echoed without a label stays hidden in place.
      uiDiagnostic: "Unexpected key [скрыто]",
      requestDiagnostic: {
        operation: "login-json",
        resource: "https://judge.example/cgi-bin/client",
        status: 403,
      },
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("returns the result of the one successful retry", async () => {
    const { session, send } = await opened();
    send.mockRejectedValueOnce(providerError({ kind: "timeout", retryable: true }, undefined));
    send.mockResolvedValueOnce(Response.json({ ok: true, result: { contest: { id: 1 } } }));
    await expect(session.status()).resolves.toMatchObject({ ref });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])("never resends a submission when retryable=%s", async (retryable) => {
    const { session, send } = await opened();
    vi.useFakeTimers();
    try {
      send.mockRejectedValue(providerError({ kind: "offline", retryable }, undefined));
      const [result] = await Promise.allSettled([
        session.submit({ problemId: problemId("1"), languageId: languageId("2"), source: "code" }),
        vi.runAllTimersAsync(),
      ]);
      expect(result).toMatchObject({
        status: "rejected",
        reason: { kind: "submitOutcomeUnknown", retryable: false },
      });
      expect(send.mock.calls.map(([{ body }]) => body?.get("action"))).toEqual([
        "submit-run",
        ...Array.from({ length: retryable ? 3 : 1 }, () => "list-runs-json"),
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a timeout before sending as timeout without retrying or claiming unknown outcome", async () => {
    const { session, send } = await opened();
    send.mockRejectedValue(
      providerError({ kind: "timeout", retryable: true }, "timeout", {
        code: "before_send_timeout",
        timeoutMs: 20,
        userMessage: "Браузер не успел подготовить запрос. Запрос не отправлен.",
        uiDiagnostic:
          "Timeout after 20 ms while installing the connection rule, before sending the request",
      }),
    );
    await expect(
      session.submit({ problemId: problemId("1"), languageId: languageId("2"), source: "code" }),
    ).rejects.toMatchObject({
      kind: "timeout",
      code: "before_send_timeout",
      timeoutMs: 20,
      userMessage: "Браузер не успел подготовить запрос. Запрос не отправлен.",
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("treats a timeout after sending a submission as submitOutcomeUnknown without retrying", async () => {
    const { session, send } = await opened();
    send.mockRejectedValue(
      providerError({ kind: "timeout", retryable: true }, "timeout", {
        timeoutMs: 20,
        uiDiagnostic: "Timeout after 20 ms while waiting for the response",
      }),
    );
    await expect(
      session.submit({ problemId: problemId("1"), languageId: languageId("2"), source: "code" }),
    ).rejects.toMatchObject({ kind: "submitOutcomeUnknown", retryable: false });
    const actions = send.mock.calls.map(([{ body }]) => body?.get("action"));
    expect(actions.filter((action) => action === "submit-run")).toHaveLength(1);
  });

  it.each(["login", "probe"] as const)("never automatically repeats %s", async (action) => {
    const { judge, send } = provider();
    send.mockRejectedValue(providerError({ kind: "offline", retryable: true }, undefined));
    const result = action === "login" ? judge.login(ref, credentials) : judge.probe(instance);
    await expect(result).rejects.toMatchObject({ kind: "offline" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("reports missing DOM support as a provider error", async () => {
    const { judge, send } = provider();
    send.mockResolvedValueOnce(new Response("<p>Participant catalog</p>"));
    vi.stubGlobal("document", undefined);
    try {
      await expect(judge.probe(instance)).rejects.toMatchObject({
        kind: "protocol",
        message: "protocol (DOM_UNAVAILABLE)",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("never repeats logout or exposes earlier credentials in the failure", async () => {
    const previousLogin = { ...credentials, password: "fixture-previous-login-password" };
    const { session, send } = await opened(previousLogin);
    const secrets = [previousLogin.password];
    send.mockImplementationOnce(({ body }) => {
      for (const name of ["SID", "EJSID"]) {
        const value = body?.get(name);
        if (typeof value !== "string") {
          throw new TypeError("Missing session credentials in fixture");
        }
        secrets.push(value);
      }
      throw new TypeError(secrets.join("/"));
    });
    let failure: unknown;
    try {
      await session.logout();
    } catch (error) {
      failure = error;
    }
    expect(isProviderError(failure) && failure.kind === "offline").toBe(true);
    expect(isProviderError(failure) && "uiDiagnostic" in failure).toBe(false);
    expect(secrets.some((secret) => JSON.stringify(failure).includes(secret))).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("does not repeat a read cancelled during transport", async () => {
    const { session, send } = await opened();
    const controller = new AbortController();
    const pending = Promise.withResolvers<Response>();
    send.mockReturnValue(pending.promise);
    const result = session.status({ signal: controller.signal });
    controller.abort();
    pending.reject(providerError({ kind: "offline", retryable: true }, undefined));
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(send).toHaveBeenCalledTimes(1);
  });
});

it.each([
  "login-json",
  "enter-contest-json",
  "logout",
  "submit-run",
  "unknown-action",
  "contest-status-json",
  "list-runs-json",
])("isolates writes and retries only known reads for %s", async (action) => {
  const send = vi.fn<Transport["send"]>().mockRejectedValue(new TypeError("disconnected"));
  const api = client({ transport: { kind: "fetch", send }, instance, observe: vi.fn() });
  await expect(api.json({ action }, () => undefined)).rejects.toThrow();
  const isReadOnly = action === "contest-status-json" || action === "list-runs-json";
  expect(send).toHaveBeenCalledTimes(isReadOnly ? 2 : 1);
  expect(send.mock.calls[0]?.[0].isReadOnly === true).toBe(isReadOnly);
});

it.each([
  ["HTTP 429", () => new Response("busy", { status: 429 })],
  ["HTTP 503", () => new Response("busy", { status: 503 })],
  ["a lost connection", () => new TypeError("disconnected")],
] as const)(
  "marks a single-attempt status read as read-only and sends it once on %s",
  async (_label, outcome) => {
    const result = outcome();
    const send = vi.fn<Transport["send"]>();
    if (result instanceof Error) {
      send.mockRejectedValue(result);
    } else {
      send.mockResolvedValue(result);
    }
    const api = client({ transport: { kind: "fetch", send }, instance, observe: vi.fn() });
    await expect(
      api.json({ action: "contest-status-json", shouldUseSingleAttempt: true }, () => undefined),
    ).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0].isReadOnly).toBe(true);
  },
);

it.each([
  ["3", 3000],
  ["Thu, 01 Jan 1970 00:00:05 GMT", 5000],
  ["Thu, 01 Jan 1970 00:00:00 GMT", 0],
  ["1.5", undefined],
  ["Invalid Date", undefined],
  ["invalid", undefined],
  [undefined, undefined],
] as const)(
  "keeps Retry-After on HTTP 429 for JSON and legacy HTML (%s)",
  async (header, expectedDelay) => {
    const now = vi.spyOn(Date, "now").mockReturnValue(0);
    const send = vi.fn<Transport["send"]>().mockResolvedValue(
      new Response("fixture reply", {
        status: 429,
        ...(header !== undefined && { headers: { "Retry-After": header } }),
      }),
    );
    try {
      const api = client({ transport: { kind: "fetch", send }, instance, observe: vi.fn() });
      const errors = await Promise.allSettled([
        api.json({ action: "login-json" }, () => undefined),
        api.read({ action: "standings" }, async (response) => {
          checkStatus(response.status);
          return await response.text();
        }),
      ]);
      expect(send).toHaveBeenCalledTimes(2);
      for (const [index, error] of errors.entries()) {
        expect(error).toMatchObject({
          status: "rejected",
          reason: {
            kind: "rateLimited",
            retryable: true,
            requestDiagnostic: {
              operation: index === 0 ? "login-json" : "standings",
              resource: "https://judge.example/cgi-bin/client",
              status: 429,
            },
          },
        });
      }
      const delays = errors.map((error) =>
        error.status === "rejected" && isProviderError(error.reason)
          ? error.reason.retryAfterMs
          : undefined,
      );
      expect(delays).toEqual([expectedDelay, expectedDelay]);
    } finally {
      now.mockRestore();
    }
  },
);

it.each([
  ["3", 3000],
  ["Thu, 01 Jan 1970 00:00:05 GMT", 5000],
  ["invalid", undefined],
  [undefined, undefined],
] as const)("exposes scoped Retry-After metadata for %s", async (header, expectedDelay) => {
  const now = vi.spyOn(Date, "now").mockReturnValue(0);
  try {
    const send = vi
      .fn<Transport["send"]>()
      .mockResolvedValueOnce(
        new Response("private response", {
          status: 503,
          ...(header !== undefined && { headers: { "Retry-After": header } }),
        }),
      )
      .mockResolvedValueOnce(new Response("private response", { status: 503 }));
    const api = client({ transport: { kind: "fetch", send }, instance, observe: vi.fn() });
    const read = api.json(
      { action: "contest-status-json", shouldUseSingleAttempt: true },
      () => undefined,
    );
    await expect(read).rejects.toMatchObject({
      kind: "protocol",
      message: "protocol (HTTP 503)",
      retryable: true,
      httpStatus: 503,
      ...(expectedDelay !== undefined && { retryAfterMs: expectedDelay }),
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0].isReadOnly).toBe(true);
    await expect(
      api.json({ action: "contest-status-json" }, () => undefined),
    ).rejects.toMatchObject({
      kind: "protocol",
      retryable: true,
    });
  } finally {
    now.mockRestore();
  }
});

it("keeps HTTP 503 Retry-After when an ambiguous submit reply is malformed JSON", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(1000);
  try {
    const send = vi.fn<Transport["send"]>().mockResolvedValueOnce(
      new Response("{}", {
        status: 503,
        headers: { "content-type": "application/json", "Retry-After": "12" },
      }),
    );
    const api = client({ transport: { kind: "fetch", send }, instance, observe: vi.fn() });
    await expect(api.json({ action: "submit-run" }, () => undefined)).rejects.toMatchObject({
      kind: "submitOutcomeUnknown",
      retryable: false,
      httpStatus: 503,
      retryAfterMs: 12_000,
      retryAt: 13_000,
    });
  } finally {
    now.mockRestore();
  }
});
