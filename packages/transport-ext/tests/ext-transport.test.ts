import { once } from "node:events";
import { createServer, type IncomingMessage, type RequestListener } from "node:http";
import { text } from "node:stream/consumers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type HttpRequest,
  isProviderError,
  type ProviderError,
  type Transport,
} from "@better-judge/contract";

import { type ConnectionRule, createExtTransport, type ExtensionApi } from "../src/index.ts";

const JUDGE = "https://judge.example";
const SID = "00112233445566ff";
const EJSID = "ffeeddccbbaa0099";
const PASSWORD = "p@ss word+1";

const SUBMISSION_TEXT = new URLSearchParams({
  action: "submit-run",
  SID,
  EJSID,
  password: PASSWORD,
}).toString();

type RuleUpdate = { addRules: ConnectionRule[]; removeRuleIds: number[] };

const api = {
  permissions: { contains: vi.fn<ExtensionApi["permissions"]["contains"]>() },
  declarativeNetRequest: {
    updateSessionRules: vi.fn<(update: RuleUpdate) => Promise<void>>(),
  },
};
const fetchMock = vi.fn<typeof fetch>();
const transport = (extensionOrigin = "chrome-extension://abcdefgh"): Transport =>
  createExtTransport({ api, extensionOrigin });

const submission = (overrides: Partial<HttpRequest> = {}): HttpRequest => ({
  method: "POST",
  url: `${JUDGE}/cgi-bin/new-client`,
  body: new URLSearchParams(SUBMISSION_TEXT),
  ...overrides,
});

const failureOf = async (work: Promise<unknown>): Promise<ProviderError> => {
  try {
    await work;
  } catch (error) {
    if (isProviderError(error)) {
      return error;
    }
    throw error;
  }
  throw new Error("Expected a ProviderError");
};

/** Every string a logger or the UI could reach through the error. */
const everythingIn = (error: ProviderError): string =>
  JSON.stringify([error, error.message, error.stack, error.cause, String(error.cause)]);

/** A fetch that answers only by following its signal, like a hung connection. */
const hangingFetch: typeof fetch = async (_input, init) =>
  await new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => {
      reject(new DOMException("The operation was aborted.", "AbortError"));
    });
  });

beforeEach(() => {
  api.permissions.contains.mockResolvedValue(true);
  api.declarativeNetRequest.updateSessionRules.mockResolvedValue();
  fetchMock.mockImplementation(async () => {
    await Promise.resolve();
    return new Response("ok");
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const withServer = async (
  listener: RequestListener,
  test: (origin: string) => Promise<void>,
): Promise<void> => {
  vi.unstubAllGlobals();
  const server = createServer(listener).listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("Missing HTTP test port");
    }
    await test(`http://127.0.0.1:${address.port}`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
};

const ruleUpdates = () => api.declarativeNetRequest.updateSessionRules.mock.calls.map(([u]) => u);

describe("request", () => {
  it("identifies itself as the extension transport", () => {
    expect(transport().kind).toBe("ext");
  });

  it("sends the request without cookies, redirects or a referrer", async () => {
    const request = submission({ headers: { "x-test": "1" } });
    await transport().send(request);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      request.url,
      expect.objectContaining({
        method: "POST",
        headers: { "x-test": "1" },
        body: request.body,
        credentials: "omit",
        redirect: "manual",
        referrerPolicy: "no-referrer",
      }),
    );
  });

  it.each(["cgi-bin/new-client", "ftp://judge.example/", `https://alice:${EJSID}@judge.example/`])(
    "rejects the unusable address %s without repeating it",
    async (url) => {
      const error = await failureOf(transport().send({ method: "GET", url }));
      expect(error).toMatchObject({ kind: "protocol", retryable: false, code: "invalid_url" });
      expect(everythingIn(error)).not.toContain(url);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    "http://judge.example/",
    "http://127.0.0.2/cgi-bin/new-client",
    "http://localhost.example/",
  ])("refuses plain HTTP for non-loopback host %s", async (url) => {
    const error = await failureOf(transport().send({ method: "GET", url }));
    expect(error).toMatchObject({ kind: "protocol", retryable: false, code: "insecure_url" });
    expect(api.permissions.contains).not.toHaveBeenCalled();
    expect(api.declarativeNetRequest.updateSessionRules).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["http://localhost:8080/path", "http://127.0.0.1:8080/path", "http://[::1]:8080/path"])(
    "allows plain HTTP for loopback address %s",
    async (url) => {
      await transport().send({ method: "GET", url });
      expect(fetchMock).toHaveBeenCalledOnce();
    },
  );

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1.5, 2_147_483_648])(
    "rejects invalid timeoutMs %s before calling browser APIs",
    async (timeoutMs) => {
      const error = await failureOf(transport().send(submission({ timeoutMs })));
      expect(error).toMatchObject({ kind: "protocol", retryable: false, code: "invalid_timeout" });
      expect(api.permissions.contains).not.toHaveBeenCalled();
      expect(api.declarativeNetRequest.updateSessionRules).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});

describe("host permission", () => {
  it.each([
    ["http://localhost:8080/path", "http://localhost/*"],
    ["http://127.0.0.1:8080/path?SID=1", "http://127.0.0.1/*"],
    ["http://[::1]:8080/path", "http://[::1]/*"],
    ["https://[::1]:8443/path", "https://[::1]/*"],
  ])("is checked for %s without the port (%s)", async (url, pattern) => {
    await transport().send({ method: "GET", url });
    expect(api.permissions.contains).toHaveBeenCalledWith({ origins: [pattern] });
    for (const [argument] of api.permissions.contains.mock.calls) {
      expect(argument).toEqual({ origins: [pattern] });
    }
  });

  it("sends nothing and installs nothing when it is missing", async () => {
    api.permissions.contains.mockResolvedValue(false);
    const error = await failureOf(transport().send(submission()));
    expect(error).toMatchObject({ kind: "forbidden", retryable: false, code: "host_permission" });
    expect(error.userMessage).toContain("Разреши расширению доступ");
    expect(error.userMessage).toContain("judge.example");
    expect(api.declarativeNetRequest.updateSessionRules).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports a permission API error separately from user refusal", async () => {
    api.permissions.contains.mockRejectedValue(new Error("Extension context invalidated."));
    const error = await failureOf(transport().send(submission()));
    expect(error).toMatchObject({
      kind: "forbidden",
      retryable: false,
      code: "host_permission_check_failed",
    });
    expect(error.userMessage).toContain("Не удалось проверить доступ");
    expect(error.userMessage).toContain("Запрос не отправлен");
    expect(error.userMessage).not.toContain("Разреши расширению доступ");
    expect(error.uiDiagnostic).toContain("Extension context invalidated.");
    expect(api.declarativeNetRequest.updateSessionRules).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is checked again after the user revokes it", async () => {
    const ext = transport();
    await ext.send(submission());
    api.permissions.contains.mockResolvedValue(false);
    const error = await failureOf(ext.send(submission()));
    expect(error).toMatchObject({ kind: "forbidden", code: "host_permission" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("sends nothing when access is revoked while connection rules are installing", async () => {
    const installed = Promise.withResolvers<undefined>();
    api.declarativeNetRequest.updateSessionRules.mockReturnValueOnce(installed.promise);
    const ext = transport();
    const pending = failureOf(ext.send(submission()));
    await vi.waitFor(() => {
      expect(api.declarativeNetRequest.updateSessionRules).toHaveBeenCalledOnce();
    });
    api.permissions.contains.mockResolvedValue(false);
    installed.resolve(undefined);
    const error = await pending;
    expect(error).toMatchObject({ kind: "forbidden", retryable: false, code: "host_permission" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("connection rule", () => {
  it("closes connections only for this extension's requests to the origin", async () => {
    await transport().send({ method: "GET", url: "http://127.0.0.1:8080/path" });
    const [update] = ruleUpdates();
    expect(update?.addRules).toEqual([
      {
        id: expect.any(Number) as number,
        priority: 1,
        action: {
          type: "modifyHeaders",
          requestHeaders: [{ header: "connection", operation: "set", value: "close" }],
        },
        condition: {
          urlFilter: "|http://127.0.0.1:8080/",
          initiatorDomains: ["abcdefgh"],
          resourceTypes: ["xmlhttprequest"],
        },
      },
    ]);
    expect(update?.removeRuleIds).toEqual([update?.addRules[0]?.id]);
  });

  it("also asks for 100 Continue on POST requests in Firefox", async () => {
    await transport("moz-extension://1234-abcd").send(submission());
    const [update] = ruleUpdates();
    expect(update?.addRules).toMatchObject([
      { action: { requestHeaders: [{ header: "connection", value: "close" }] } },
      {
        action: { requestHeaders: [{ header: "expect", operation: "set", value: "100-continue" }] },
        condition: {
          urlFilter: `|${JUDGE}/`,
          initiatorDomains: ["1234-abcd"],
          resourceTypes: ["xmlhttprequest"],
          requestMethods: ["post"],
        },
      },
    ]);
    expect(update?.addRules[0]?.condition).not.toHaveProperty("requestMethods");
    const ids = update?.addRules.map(({ id }) => id);
    expect(new Set(ids).size).toBe(2);
    expect(update?.removeRuleIds).toEqual(ids);
  });

  it("installs the same Firefox POST rule even when a POST carries no body", async () => {
    await transport("moz-extension://1234-abcd").send({ method: "POST", url: `${JUDGE}/empty` });
    const [update] = ruleUpdates();
    expect(update?.addRules[1]?.condition.requestMethods).toEqual(["post"]);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("is installed once for parallel first requests, before any of them is sent", async () => {
    const installed = Promise.withResolvers<undefined>();
    api.declarativeNetRequest.updateSessionRules.mockReturnValue(installed.promise);
    const ext = transport();
    const sends = [
      ext.send({ method: "GET", url: `${JUDGE}/a` }),
      ext.send(submission()),
      ext.send(submission({ isReadOnly: true })),
    ];
    await vi.waitFor(() => {
      expect(api.declarativeNetRequest.updateSessionRules).toHaveBeenCalledOnce();
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchMock).not.toHaveBeenCalled();
    installed.resolve(undefined);
    await Promise.all(sends);
    await ext.send(submission());
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(api.declarativeNetRequest.updateSessionRules).toHaveBeenCalledOnce();
  });

  it("has a stable id per origin, so another page replaces only the same rule", async () => {
    await transport().send(submission());
    await transport().send(submission());
    await transport().send(submission({ url: "https://other.example/" }));
    const [first, second, other] = ruleUpdates().map(({ addRules }) => addRules[0]);
    expect(second).toEqual(first);
    expect(other?.id).not.toBe(first?.id);
  });

  it.each([
    ["https://an.example", "https://c0.example"],
    ["https://ejudge.an.edu", "https://ejudge.c0.edu"],
    ["https://ao.example", "https://c1.example"],
    ["https://al1.example", "https://c.1.example"],
    ["https://ak1.example", "https://c-1.example"],
  ])(
    "keeps shared session rules separate for %s and %s across extension pages",
    async (firstOrigin, secondOrigin) => {
      const store = new Map<number, ConnectionRule>();
      api.declarativeNetRequest.updateSessionRules.mockImplementation(
        async ({ addRules, removeRuleIds }) => {
          await Promise.resolve();
          for (const id of removeRuleIds) {
            store.delete(id);
          }
          for (const rule of addRules) {
            store.set(rule.id, rule);
          }
        },
      );
      const firstPage = transport("moz-extension://1234-abcd");
      const secondPage = transport("moz-extension://1234-abcd");
      await firstPage.send(submission({ url: `${firstOrigin}/submit` }));
      await secondPage.send(submission({ url: `${secondOrigin}/submit` }));
      await firstPage.send(submission({ url: `${firstOrigin}/submit` }));
      const filters = [...store.values()].map(({ condition }) => condition.urlFilter);
      expect(filters.filter((filter) => filter === `|${firstOrigin}/`)).toHaveLength(2);
      expect(filters.filter((filter) => filter === `|${secondOrigin}/`)).toHaveLength(2);
    },
  );

  it("assigns distinct rule id pairs across 200 different origins", async () => {
    const ext = transport("moz-extension://1234-abcd");
    for (let index = 0; index < 200; index += 1) {
      await ext.send({ method: "GET", url: `https://judge-${index}.example/status` });
    }
    const ids = ruleUpdates().flatMap(({ addRules }) => addRules.map(({ id }) => id));
    expect(new Set(ids).size).toBe(400);
  });

  it.each([
    ["a submission", submission()],
    // A read outside the rule would leave a connection open for the next submission.
    ["a read", submission({ isReadOnly: true })],
  ])("blocks %s when it cannot be installed", async (_name, request) => {
    api.declarativeNetRequest.updateSessionRules.mockRejectedValue(new Error("Rule limit"));
    const error = await failureOf(transport().send(request));
    expect(error).toMatchObject({ kind: "protocol", retryable: true, code: "connection_rule" });
    expect(error.userMessage).toContain("Запрос не отправлен");
    expect(error.uiDiagnostic).toContain("Rule limit");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails every parallel request, then is installed by the next one", async () => {
    api.declarativeNetRequest.updateSessionRules.mockRejectedValueOnce(new Error("Rule limit"));
    const ext = transport();
    const results = await Promise.allSettled([ext.send(submission()), ext.send(submission())]);
    expect(results.map(({ status }) => status)).toEqual(["rejected", "rejected"]);
    expect(fetchMock).not.toHaveBeenCalled();
    await ext.send(submission());
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(api.declarativeNetRequest.updateSessionRules).toHaveBeenCalledTimes(2);
  });

  it("recovers after a synchronous throw from the browser rule API", async () => {
    api.declarativeNetRequest.updateSessionRules.mockImplementationOnce(() => {
      throw new Error("Rule API unavailable");
    });
    const ext = transport();
    const error = await failureOf(ext.send(submission()));
    expect(error).toMatchObject({ kind: "protocol", retryable: true, code: "connection_rule" });
    expect(error.uiDiagnostic).toContain("Rule API unavailable");
    await ext.send(submission());
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(api.declarativeNetRequest.updateSessionRules).toHaveBeenCalledTimes(2);
  });

  it("retries rule installation after a hung attempt times out and ignores late settlement", async () => {
    const stuck = Promise.withResolvers<undefined>();
    api.declarativeNetRequest.updateSessionRules.mockReturnValueOnce(stuck.promise);
    const ext = transport();
    const error = await failureOf(ext.send(submission({ timeoutMs: 20 })));
    expect(error).toMatchObject({ kind: "timeout", timeoutMs: 20 });
    expect(fetchMock).not.toHaveBeenCalled();

    // The API recovers: a new request installs the rule fresh and succeeds.
    await ext.send(submission());
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(api.declarativeNetRequest.updateSessionRules).toHaveBeenCalledTimes(2);

    // Late rejection of the abandoned first attempt must neither cause an unhandled rejection nor
    // evict the working cached installation.
    stuck.reject(new Error("Stale failure"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    await ext.send(submission());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(api.declarativeNetRequest.updateSessionRules).toHaveBeenCalledTimes(2);
  });
});

describe("cancellation and timeout before sending", () => {
  it("installs nothing and sends nothing when the permission check outlasts cancellation or timeout", async () => {
    const pending = Promise.withResolvers<boolean>();
    api.permissions.contains.mockReturnValue(pending.promise);
    const caller = new AbortController();
    const ext = transport();
    const cancelled = ext.send(submission(), caller.signal);
    const late = failureOf(ext.send(submission({ timeoutMs: 20 })));
    caller.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    const error = await late;
    expect(error).toMatchObject({
      kind: "timeout",
      retryable: true,
      code: "before_send_timeout",
      timeoutMs: 20,
    });
    expect(error.userMessage).toContain("Запрос не отправлен");
    expect(error.uiDiagnostic).toContain("before sending the request");
    pending.resolve(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.declarativeNetRequest.updateSessionRules).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends nothing when the rule installation outlasts cancellation or timeout", async () => {
    const pending = Promise.withResolvers<undefined>();
    api.declarativeNetRequest.updateSessionRules.mockReturnValue(pending.promise);
    const caller = new AbortController();
    const ext = transport();
    const cancelled = ext.send(submission(), caller.signal);
    const late = failureOf(ext.send(submission({ timeoutMs: 20 })));
    caller.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    const error = await late;
    expect(error).toMatchObject({
      kind: "timeout",
      retryable: true,
      code: "before_send_timeout",
      timeoutMs: 20,
    });
    expect(error.userMessage).toContain("Запрос не отправлен");
    expect(error.uiDiagnostic).toContain("before sending the request");
    pending.resolve(undefined);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not let one caller cancel the rule others are waiting for", async () => {
    const installed = Promise.withResolvers<undefined>();
    api.declarativeNetRequest.updateSessionRules.mockReturnValue(installed.promise);
    const caller = new AbortController();
    const ext = transport();
    const cancelled = ext.send(submission(), caller.signal);
    const patient = ext.send(submission());
    caller.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    installed.resolve(undefined);
    await expect(patient).resolves.toMatchObject({ status: 200 });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not call browser APIs for an already aborted signal", async () => {
    await expect(transport().send(submission(), AbortSignal.abort())).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(api.permissions.contains).not.toHaveBeenCalled();
    expect(api.declarativeNetRequest.updateSessionRules).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("failures", () => {
  it("reports a lost connection once, with the browser's reason", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const error = await failureOf(transport().send(submission()));
    expect(error).toMatchObject({
      kind: "offline",
      retryable: true,
      uiDiagnostic: "TypeError: Failed to fetch (while waiting for the response)",
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("distinguishes cancellation from a timeout", async () => {
    fetchMock.mockImplementation(hangingFetch);
    const caller = new AbortController();
    const cancelled = transport().send(submission(), caller.signal);
    setTimeout(() => {
      caller.abort(new Error("custom reason"));
    }, 10);
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    const error = await failureOf(transport().send(submission({ timeoutMs: 20 })));
    expect(error).toMatchObject({ kind: "timeout", retryable: true, timeoutMs: 20 });
    expect(error.code).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("turns a hidden redirect into an explicit error", async () => {
    const redirect = Object.defineProperties(new Response(), {
      type: { value: "opaqueredirect" },
      status: { value: 0 },
      url: { value: `${JUDGE}/cgi-bin/new-client?SID=${SID}` },
    });
    fetchMock.mockResolvedValue(redirect);
    const error = await failureOf(
      transport().send(submission({ url: `${JUDGE}/cgi-bin/new-client?SID=${SID}` })),
    );
    expect(error).toMatchObject({ kind: "protocol", retryable: false, code: "redirect" });
    expect(error.userMessage).toContain("перенаправил");
    expect(error.uiDiagnostic).toContain(`${JUDGE}/cgi-bin/new-client;`);
    expect(everythingIn(error)).not.toContain(SID);
  });

  it("keeps credentials out of errors in raw, percent and form encodings and writes no logs", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level),
    );
    const formPassword = new URLSearchParams([["v", PASSWORD]]).toString().slice(2);
    const token = "tok en+1";
    const cookie = "session=secret-cookie-val";
    const authorization = "Basic dXNlcjpwYXNz";
    const url = `${JUDGE}/cgi-bin/new-client?SID=${SID}&token=${encodeURIComponent(token)}#EJSID=${EJSID}`;
    fetchMock.mockRejectedValue(
      new TypeError(
        `Cannot load ${url}: ${PASSWORD} ${encodeURIComponent(PASSWORD)} ${formPassword} ${EJSID} ${token} ${cookie} ${authorization}`,
      ),
    );
    const error = await failureOf(
      transport().send(
        submission({ url, headers: { Cookie: cookie, Authorization: authorization } }),
      ),
    );
    const exposed = everythingIn(error);
    expect(exposed).toContain(`Cannot load ${JUDGE}/cgi-bin/new-client`);
    for (const secret of [
      SID,
      EJSID,
      PASSWORD,
      encodeURIComponent(PASSWORD),
      formPassword,
      token,
      cookie,
      authorization,
    ]) {
      expect(exposed).not.toContain(secret);
    }
    for (const log of logs) {
      expect(log).not.toHaveBeenCalled();
    }
  });

  it("handles lone surrogates in secret headers without throwing URIError", async () => {
    const malformed = "bad-\ud800-token";
    fetchMock.mockRejectedValue(new TypeError(`Network reset: ${malformed}`));
    const error = await failureOf(
      transport().send(submission({ headers: { Authorization: malformed } })),
    );
    expect(error.kind).toBe("offline");
    expect(error.uiDiagnostic).toContain("Network reset:");
    expect(everythingIn(error)).not.toContain(malformed);
  });
});

describe("response from a real server", () => {
  it("exposes the status, headers, bytes and an address without a query", async () => {
    const received: string[] = [];
    const reply = async (request: IncomingMessage): Promise<void> => {
      received.push(await text(request));
    };
    await withServer(
      (request, response) => {
        void reply(request);
        response.writeHead(403, { "x-reply": "yes" }).end(Buffer.from([0, 255, 0xd0, 0x96]));
      },
      async (origin) => {
        const response = await transport().send(submission({ url: `${origin}/run?SID=${SID}#x` }));
        expect(response.status).toBe(403);
        expect(response.url).toBe(`${origin}/run`);
        expect(response.headers.get("x-reply")).toBe("yes");
        const bytes = await response.bytes();
        expect([...bytes]).toEqual([0, 255, 0xd0, 0x96]);
        bytes.fill(1);
        expect([...(await response.bytes())]).toEqual([0, 255, 0xd0, 0x96]);
        expect(await response.text()).toContain("Ж");
        expect(received).toEqual([SUBMISSION_TEXT]);
      },
    );
  });

  it("applies the timeout and the signal until the body ends", async () => {
    await withServer(
      (_request, response) => {
        response.writeHead(200).write("partial");
      },
      async (origin) => {
        const request = { method: "GET", url: origin, timeoutMs: 300 } as const;
        const error = await failureOf(transport().send(request));
        expect(error).toMatchObject({ kind: "timeout", timeoutMs: 300 });
        expect(error.uiDiagnostic).toContain("reading the HTTP 200 body");
        await expect(
          transport().send({ method: "GET", url: origin }, AbortSignal.timeout(300)),
        ).rejects.toMatchObject({ name: "AbortError" });
      },
    );
  });

  it("reports a body cut short as a lost connection", async () => {
    await withServer(
      (_request, response) => {
        response.writeHead(200, { "content-length": "100" }).write("partial");
        setTimeout(() => response.destroy(), 50);
      },
      async (origin) => {
        const error = await failureOf(transport().send({ method: "GET", url: origin }));
        expect(error.kind).toBe("offline");
        expect(error.uiDiagnostic).toContain("reading the HTTP 200 body");
      },
    );
  });
});
