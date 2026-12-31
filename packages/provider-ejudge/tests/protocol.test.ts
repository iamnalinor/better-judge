// @vitest-environment jsdom
import { describe, expect, it, type Mock, vi } from "vitest";

import {
  type HttpResponse,
  isProviderError,
  languageId,
  problemId,
  providerError,
  type Transport,
} from "@better-judge/contract";

import { client } from "../src/client/ejudge-client.ts";
import { checkLoginPage, unwrap } from "../src/client/envelope.ts";
import { decodeContest } from "../src/decode/contest.ts";
import { decodeProblem } from "../src/decode/problem.ts";
import { decodeRun } from "../src/decode/run-details.ts";
import { decodeRuns } from "../src/decode/runs.ts";
import { decodeMessages } from "../src/decode/submission.ts";
import { verdict } from "../src/decode/verdict.ts";
import { createEjudgeProvider, reconcileSubmit } from "../src/index.ts";
import { submissions } from "../src/session/submissions.ts";
import { disabledClars, disabledStandings } from "./legacy-fixtures.ts";

const instance = { origin: "https://judge.example", entryPath: "/cgi-bin/client" };
const ref = { instance, contestId: "1" };
const input = { problemId: problemId("1"), languageId: languageId("2"), source: "code" };
function response(body: string, type = "text/json"): HttpResponse {
  return new Response(body, { status: 200, headers: { "content-type": type } });
}
const sentActions = (send: Mock<Transport["send"]>) =>
  send.mock.calls.map(([request]) => request.body?.get("action"));
describe("participant replies", () => {
  it.each([
    ["ERR_CONTEST_NOT_STARTED", "contestNotRunning"],
    ["ERR_INV_SESSION", "sessionExpired"],
    ["ERR_PERMISSION_DENIED", "forbidden"],
  ])("preserves %s as the rejection reason", (symbol, kind) => {
    expect(() =>
      unwrap(JSON.stringify({ ok: false, error: { symbol } }), "contest-status-json"),
    ).toThrow(`${kind} (${symbol})`);
  });
  it.each([
    [{ num: 25 }, "alreadyEnded"],
    [{ symbol: "ERR_CONTEST_NOT_STARTED" }, "notStartedYet"],
    [{ num: 19 }, "noUser"],
    [{ symbol: "ERR_INV_USER_LOGIN" }, "invalidLogin"],
  ])("exposes a precise reason for %j", (failure, reason) => {
    expect(() => unwrap(JSON.stringify({ ok: false, error: failure }), "login-json")).toThrow(
      expect.objectContaining({ notice: reason }),
    );
  });
  it("keeps a safe numeric diagnostic for unfamiliar eJudge errors", () => {
    const reply = {
      ok: false,
      error: { num: 999, symbol: "ERR_PRIVATE_SENTINEL", message: "private request" },
    };
    expect(() => unwrap(JSON.stringify(reply), "submit-run")).toThrow("protocol (999)");
  });

  it("preserves submit rejection messages in uiDiagnostic while scrubbing echoed source and secrets", async () => {
    const source = "print('unique_solution_body_42')\n";
    const send = vi
      .fn<Transport["send"]>()
      .mockResolvedValueOnce(
        Response.json({
          ok: false,
          server_time: 1_700_000_000,
          error: {
            num: 78,
            symbol: "ERR_RUN_QUOTA_EXCEEDED",
            message: "Max total size 1024 bytes",
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({ ok: true, server_time: 1_700_000_000, result: { runs: [] } }),
      )
      .mockResolvedValueOnce(
        Response.json({
          ok: false,
          server_time: 1_700_000_000,
          error: {
            num: 901,
            symbol: "ERR_COMPILER_UNAVAILABLE",
            message: "Python 3 compiler is unavailable",
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          ok: false,
          server_time: 1_700_000_000,
          error: {
            num: 901,
            symbol: "ERR_COMPILER_UNAVAILABLE",
            message: `Rejected ${source.trim()}; api_token=testA; Cookie=key=testB; Authorization=Basic testC`,
          },
        }),
      );
    const api = submissions(
      client({ transport: { kind: "fetch", send }, instance, observe: vi.fn() }),
    );
    await expect(api.submit({ ...input, source })).rejects.toMatchObject({
      kind: "forbidden",
      message: "forbidden (ERR_RUN_QUOTA_EXCEEDED)",
      notice: "quota",
      uiDiagnostic: "Max total size 1024 bytes",
    });
    await expect(api.submit({ ...input, source })).rejects.toMatchObject({
      kind: "protocol",
      message: "protocol (901)",
      uiDiagnostic: "Python 3 compiler is unavailable",
    });
    await expect(api.submit({ ...input, source })).rejects.toMatchObject({
      kind: "protocol",
      message: "protocol (901)",
      uiDiagnostic: "Rejected [скрыто]",
    });
  });

  it("distinguishes a login form from an unrelated HTML page", () => {
    expect(() => unwrap('<form><input type="password"></form>', "list-runs-json")).toThrow(
      "sessionExpired",
    );
    expect(() => unwrap("<h1>Maintenance</h1>", "list-runs-json")).toThrow("protocol");
  });
  it.each([200, 403, 503])(
    "recognizes the participant password change form on HTTP %i",
    async (status) => {
      const logger = { debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
      const form =
        '<form><input type="password" name="oldpasswd"><input type="password" name="newpasswd1"><input type="password" name="newpasswd2"></form>';
      const send = vi
        .fn<Transport["send"]>()
        .mockResolvedValueOnce(
          Response.json({
            ok: true,
            result: {
              SID: "aaaaaaaaaaaaaaaa",
              EJSID: "bbbbbbbbbbbbbbbb",
              user_id: 1,
              user_login: "user",
              contest_id: 1,
            },
          }),
        )
        .mockResolvedValueOnce(
          new Response(form, { status, headers: { "content-type": "text/html" } }),
        )
        .mockResolvedValueOnce(Response.json({ ok: true }));
      const provider = createEjudgeProvider({ transport: { kind: "fetch", send }, logger });
      await expect(
        provider.login(ref, { login: "user", password: "fixture" }),
      ).rejects.toMatchObject({
        kind: "forbidden",
        retryable: false,
        notice: "changePassword",
      });
      expect(logger.debug).not.toHaveBeenCalled();
      expect(
        send.mock.calls.map(
          ([request]) => request.body instanceof URLSearchParams && request.body.get("action"),
        ),
      ).toEqual(["login-json", "contest-status-json", "logout"]);
    },
  );

  it("rejects uppercase tokens before opening the participant session", async () => {
    const send = vi.fn<Transport["send"]>().mockResolvedValueOnce(
      Response.json({
        ok: true,
        result: {
          SID: "AAAAAAAAAAAAAAAA",
          EJSID: "bbbbbbbbbbbbbbbb",
          user_id: 1,
          user_login: "user",
          contest_id: 1,
        },
      }),
    );
    const provider = createEjudgeProvider({ transport: { kind: "fetch", send } });
    await expect(provider.login(ref, { login: "user", password: "fixture" })).rejects.toMatchObject(
      { kind: "protocol" },
    );
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("reopens a saved participant session without sending another login", async () => {
    const saved = {
      ref,
      user: { id: "1", login: "user", displayName: "User" },
      pair: { SID: "aaaaaaaaaaaaaaaa", EJSID: "bbbbbbbbbbbbbbbb" },
    };
    const send = vi
      .fn<Transport["send"]>()
      .mockResolvedValueOnce(Response.json({ ok: true, result: { contest: { id: 1 } } }))
      .mockResolvedValueOnce(new Response(""))
      .mockResolvedValueOnce(new Response(disabledStandings))
      .mockResolvedValueOnce(new Response(disabledClars));
    const provider = createEjudgeProvider({ transport: { kind: "fetch", send } });

    await expect(provider.restoreSession(saved)).resolves.toMatchObject({
      ref,
      user: { ...saved.user, displayName: "user" },
    });
    expect(send.mock.calls[0]?.[0].body).toEqual(
      new URLSearchParams({ action: "contest-status-json", json: "1", ...saved.pair }),
    );
    expect(send.mock.calls.map(([req]) => req.body?.get("action"))).toEqual([
      "contest-status-json",
      "main-page",
      "standings",
      "view-clars",
    ]);
  });

  it("accepts a legacy numeric rejection", () => {
    expect(() => unwrap('{"ok":false,"error":{"num":148}}', "contest-status-json")).toThrow(
      "sessionExpired (ERR_INV_SESSION)",
    );
  });
  it.each(["text/json", "application/json"])(
    "accepts %s and checks the requested contest",
    async (type) => {
      const value =
        '{"ok":true,"action":"contest-info-json","server_time":0,"result":{"contest_id":1,"contest_name":"Practice","future":1}}';
      const send = vi
        .fn<Transport["send"]>()
        .mockResolvedValueOnce(response(value, type))
        .mockResolvedValueOnce(response(value, type));
      const provider = createEjudgeProvider({ transport: { kind: "fetch", send } });
      await expect(provider.contestInfo(ref)).resolves.toEqual({ ref, title: "Practice" });
      await expect(provider.contestInfo({ ...ref, contestId: "2" })).rejects.toMatchObject({
        kind: "protocol",
      });
    },
  );
  it.each([
    ["<title>Invalid contest</title>", "no"],
    ["<title>Ошибка: Неверный турнир</title>", "no"],
    ['<a href="?contest_id=1">One</a>', "yes"],
    ["<p>Welcome</p>", "unknown"],
  ])("probes only the anonymous entry page", async (html, value) => {
    const send = vi.fn<Transport["send"]>().mockResolvedValue(response(html, "text/html"));
    const provider = createEjudgeProvider({ transport: { kind: "fetch", send } });
    expect((await provider.probe(instance)).contestList).toBe(value);
    expect(send).toHaveBeenCalledExactlyOnceWith(
      { method: "GET", url: instance.origin + instance.entryPath },
      undefined,
    );
  });
  it.each([
    [403, "forbidden"],
    [404, "notFound"],
    [500, "protocol"],
  ] as const)(
    "rejects anonymous HTML HTTP %s before recording catalog evidence",
    async (status, kind) => {
      const send = vi.fn<Transport["send"]>().mockResolvedValue(
        new Response('<title>Invalid contest</title><a href="?contest_id=1">Contest</a>', {
          status,
          headers: { "content-type": "text/html" },
        }),
      );
      const provider = createEjudgeProvider({ transport: { kind: "fetch", send } });
      await expect(provider.probe(instance)).rejects.toMatchObject({
        kind,
        message: `${kind} (HTTP ${status})`,
      });
      expect(provider.profile(instance).contestList).toBe("unknown");
    },
  );
  it("forwards the response URL supplied by the transport", async () => {
    const finalUrl = new URL("/participant", instance.origin).href;
    const upstream = Object.defineProperty(new Response("catalog"), "url", { value: finalUrl });
    const send = vi.fn<Transport["send"]>().mockResolvedValue(upstream);
    const api = client({ transport: { kind: "fetch", send }, instance, observe: vi.fn() });
    await expect(
      api.read({ action: "probe" }, async (response) => [response.url, await response.text()]),
    ).resolves.toEqual([finalUrl, "catalog"]);
  });

  it("keeps unavailable clocks and phase absent and recognizes compiler versions", () => {
    const contest = decodeContest(ref, {
      result: {
        contest: { id: 1 },
        compilers: [
          { id: 3, short_name: "g++", long_name: "GNU C++ @ 4.4.3" },
          { id: 4, short_name: "java" },
        ],
      },
    });
    expect(contest.phase).toBeUndefined();
    expect(contest.serverTime).toBeUndefined();
    expect(contest.languages.map((l) => l.toolchain)).toEqual([
      { family: "cpp", kind: "gcc", version: "4.4.3" },
      undefined,
    ]);
  });
  it("reports only hard deadlines and ignores soft deadlines", () => {
    const r = decodeProblem(
      {
        problem: { id: 1, short_name: "A" },
        problem_status: {
          is_viewable: true,
          is_submittable: false,
          date_penalty: 7,
          deadline: 500,
          next_soft_deadline: 40,
        },
      },
      [],
    );
    expect(r.notes).toEqual([{ at: 500_000, problemId: "1", blocksSubmission: true }]);
  });
  it("preserves unfamiliar verdicts and resources while dropping virtual records", () => {
    const runs = [11, 20, 21, 22, 44, 95, 99].map((status) => ({
      run_id: status,
      run_time: 2,
      prob_id: 1,
      status,
      time_ms: 3,
      max_memory_used: 400,
    }));
    const decoded = decodeRuns({ runs });
    expect(decoded.map((r) => r.verdict)).toEqual([
      { kind: "PENDING" },
      { kind: "unknown", code: 44 },
      { kind: "Q" },
    ]);
    expect(decoded[0]).toMatchObject({ timeMs: 3, memoryBytes: 400 });
  });
  it("decodes the compiler log as UTF-8 bytes from standard Base64", () => {
    expect(
      decodeRun({
        run: { run_id: 0, run_time: 1, prob_id: 1, status: 1 },
        compiler_output: { content: { method: 1, size: 5, data: "Y2Fmw6k=" } },
      }),
    ).toMatchObject({ compilerLog: "café", verdict: { kind: "CE" } });
  });

  it.each([
    { method: 1, size: 5, data: "invalid!" },
    { method: 1, size: 4, data: "Y2Fmw6k=" },
  ])("rejects malformed or truncated compiler log bytes", (content) => {
    expect(() =>
      decodeRun({
        run: { run_id: 0, run_time: 1, prob_id: 1, status: 1 },
        compiler_output: { content },
      }),
    ).toThrow("protocol");
  });

  it("reads partial inline data and run message metadata", () => {
    expect(
      decodeRun({
        run: { run_id: 0, run_time: 1, prob_id: 1, status: 0 },
        testing_report: { tests: [{ num: 1, status: 0, input: { size: 100, data: "prefix" } }] },
      }),
    ).toMatchObject({
      protocolDepth: "testData",
      tests: [{ data: { input: { preview: "prefix", sizeBytes: 100 } } }],
    });
    expect(
      decodeMessages({ messages: [{ clar_id: 1, subject: "note", time_us: 1_000_000 }] }),
    ).toEqual([{ id: "1", subject: "note", sentAt: 1000 }]);
  });
});
describe("failed test of a run", () => {
  const report = {
    tests: [
      { num: 1, status: 0 },
      { num: 2, status: 0 },
      { num: 3, status: 5 },
    ],
  };
  it("takes the first failing visible test when the judge reports only passed tests", () => {
    expect(
      decodeRun({
        run: { run_id: 1, run_time: 1, prob_id: 1, status: 5, passed_tests: 2 },
        testing_report: report,
      }),
    ).toMatchObject({ failedTest: 3, passedTests: 2 });
  });
  it("reads the protocol when the judge sends 0 instead of a test number", () => {
    expect(
      decodeRun({
        run: { run_id: 1, run_time: 1, prob_id: 1, status: 5, failed_test: 0, passed_tests: 2 },
        testing_report: report,
      }),
    ).toMatchObject({ failedTest: 3, passedTests: 2 });
    expect(
      decodeRun({ run: { run_id: 1, run_time: 1, prob_id: 1, status: 5, failed_test: 0 } }),
    ).not.toHaveProperty("failedTest");
  });
  it("keeps the judge's own number and adds none to a run that did not fail a test", () => {
    expect(
      decodeRun({
        run: { run_id: 1, run_time: 1, prob_id: 1, status: 5, failed_test: 7 },
        testing_report: report,
      }).failedTest,
    ).toBe(7);
    expect(
      decodeRun({
        run: { run_id: 1, run_time: 1, prob_id: 1, status: 0 },
        testing_report: { tests: [{ num: 1, status: 0 }] },
      }),
    ).not.toHaveProperty("failedTest");
    expect(
      decodeRun({ run: { run_id: 1, run_time: 1, prob_id: 1, status: 5, passed_tests: 2 } }),
    ).not.toHaveProperty("failedTest");
  });
});
describe("submission transport", () => {
  it.each(["1e3", " 1", "01"])("rejects malformed ID %s before dispatch", async (bad) => {
    const send = vi.fn<Transport["send"]>();
    const api = submissions(
      client({ transport: { kind: "fetch", send }, instance, observe: vi.fn() }),
    );
    await expect(api.submit({ ...input, problemId: problemId(bad) })).rejects.toMatchObject({
      kind: "protocol",
    });
    await expect(api.submit({ ...input, languageId: languageId(bad) })).rejects.toMatchObject({
      kind: "protocol",
    });
    expect(send).not.toHaveBeenCalled();
  });
  it.each(["timeout", "truncated"])(
    "does not repeat a submission on %s and lists all candidates",
    async (mode) => {
      const runs = [1, 2, 3].map((n) => ({
        run_id: n,
        run_time: n === 3 ? 10 : 2,
        prob_id: 1,
        status: 0,
      }));
      // eslint-disable-next-line @typescript-eslint/require-await -- The stand computes replies synchronously.
      const send = vi.fn<Transport["send"]>(async () =>
        response(JSON.stringify({ ok: true, result: { runs } })),
      );
      if (mode === "timeout") {
        send.mockRejectedValueOnce(providerError({ kind: "timeout", retryable: true }, undefined));
      } else {
        send.mockResolvedValueOnce(response('{"ok":true,"result":'));
      }
      const api = submissions(
        client({ transport: { kind: "fetch", send }, instance, observe: vi.fn() }),
      );
      await expect(api.submit(input)).rejects.toMatchObject({
        kind: "submitOutcomeUnknown",
        retryable: false,
      });
      expect(sentActions(send).filter((action) => action === "submit-run")).toHaveLength(1);
      expect(
        (await reconcileSubmit(api, { problemId: input.problemId, from: 2001, to: 3000 })).map(
          (r) => r.id,
        ),
      ).toEqual(["1", "2"]);
    },
  );
  it.each([200, 408, 500, 502, 503, 504])(
    "preserves confirmed outcomes of submit-run on HTTP %i",
    async (status) => {
      const action = "submit-run";
      const send = vi.fn<Transport["send"]>();
      const api = client({ transport: { kind: "fetch", send }, instance, observe: vi.fn() });
      const submit = async () => await submissions(api).submit(input);
      for (const body of [
        "Gateway timeout",
        "{}",
        '{"ok":false,"error":{"symbol":"BAD_GATEWAY"}}',
        '{"ok":false,"error":{"symbol":"BAD_GATEWAY","num":502}}',
        '{"ok":false,"error":{"symbol":"BAD_GATEWAY","num":60}}',
        '{"ok":false,"error":{"symbol":"ERR_UPSTREAM_TIMEOUT"}}',
        '{"ok":false,"error":{"num":60}}',
        '{"ok":false,"error":{"num":502}}',
        '{"ok":false,"error":{"num":503}}',
        '{"ok":false,"error":{"symbol":"ERR_INV_PROB_ID","num":60}}',
        '{"ok":false,"server_time":1700000000,"error":{"symbol":"ERR_INV_PROB_ID"}}',
        '{"ok":false,"server_time":1700000000,"error":{"num":60}}',
        '{"ok":false,"server_time":1700000000,"error":{"symbol":"ERR_INV_PROB_ID","num":503}}',
        '{"ok":true,"result":{}}',
        '{"ok":false,"error":{}}',
      ]) {
        send.mockClear();
        send.mockResolvedValueOnce(new Response(body, { status }));
        send.mockResolvedValueOnce(
          response('{"ok":false,"error":{"num":148,"symbol":"ERR_INV_SESSION"}}'),
        );
        await expect(submit()).rejects.toMatchObject({
          kind: "submitOutcomeUnknown",
          retryable: false,
        });
        expect(sentActions(send)).toEqual([action, "list-runs-json"]);
      }
      send.mockResolvedValueOnce(
        Response.json(
          {
            ok: false,
            action,
            server_time: 1_700_000_000,
            error: { num: 60, symbol: "ERR_INV_PROB_ID" },
          },
          { status },
        ),
      );
      await expect(submit()).rejects.toMatchObject({
        kind: "notFound",
        notice: "invalidProblem",
      });
      const result = { run_id: 5 };
      send.mockResolvedValueOnce(Response.json({ ok: true, action, result }, { status }));
      await expect(submit()).resolves.toEqual({ runId: "5" });
    },
  );

  it("retries a lost read once and preserves caller cancellation", async () => {
    const send = vi.fn<Transport["send"]>().mockRejectedValue(new TypeError("disconnected"));
    const api = submissions(
      client({ transport: { kind: "fetch", send }, instance, observe: vi.fn() }),
    );
    await expect(api.runs({})).rejects.toMatchObject({ kind: "offline" });
    expect(send).toHaveBeenCalledTimes(2);
    await expect(api.submit(input, AbortSignal.abort("reason"))).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(send).toHaveBeenCalledTimes(2);
  });
  it("keeps request secrets out of errors and logger calls", async () => {
    const secrets = ["a12ba12ba12ba12b", "b34cb34cb34cb34c", "private-password"];
    const sensitive = secrets.join("/");
    const logger = { debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const send = vi.fn<Transport["send"]>().mockResolvedValue(
      response(
        JSON.stringify({
          ok: false,
          error: { symbol: "ERR_PERMISSION_DENIED", message: sensitive },
        }),
      ),
    );
    const provider = createEjudgeProvider({ transport: { kind: "fetch", send }, logger });
    let error: unknown;
    try {
      await provider.login(ref, { login: "user", password: secrets.join("/") });
    } catch (error_) {
      error = error_;
    }
    expect(isProviderError(error)).toBe(true);
    if (!isProviderError(error)) {
      throw new Error("Missing provider error");
    }
    expect(error.notice).toBe("loginDenied");
    expect(error.message).toBe("invalidCredentials (ERR_PERMISSION_DENIED)");
    const values = [
      error.message,
      error.stack,
      JSON.stringify(error),
      ...Object.values(logger).map((v) => JSON.stringify(v.mock.calls)),
    ].join(" ");
    for (const secret of secrets) {
      expect(values).not.toContain(secret);
    }
  });
});

it("decodes UTF-8 compiler logs in browsers without Uint8Array.fromBase64", () => {
  const original = Object.getOwnPropertyDescriptor(Uint8Array, "fromBase64");
  try {
    Reflect.deleteProperty(Uint8Array, "fromBase64");
    expect(
      decodeRun({
        run: { run_id: 0, run_time: 1, prob_id: 1, status: 1 },
        compiler_output: { content: { method: 1, size: 2, data: "0ZE=" } },
      }).compilerLog,
    ).toBe("ё");
  } finally {
    if (original !== undefined) {
      Object.defineProperty(Uint8Array, "fromBase64", original);
    }
  }
});

it("keeps the most recent probe evidence for an endpoint", async () => {
  const pending = Promise.withResolvers<Response>();
  const send = vi
    .fn<Transport["send"]>()
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(new Response('<a href="?contest_id=1">One</a>'));
  const provider = createEjudgeProvider({ transport: { kind: "fetch", send } });
  const slow = provider.probe(instance);
  await provider.probe({ ...instance });
  pending.resolve(new Response("<title>Invalid contest</title>"));
  expect((await slow).contestList).toBe("yes");
  expect(provider.profile(instance).contestList).toBe("yes");
});

it("maps eJudge security and style violations by numeric status independently of their abbreviations", () => {
  expect(verdict(13)).toEqual({ kind: "SV" });
  expect(verdict(14)).toEqual({ kind: "ST" });
});
it.each([
  "Error: Invalid session",
  "Ошибка: Неверный идентификатор сессии.",
  "Ошибка: Неверная сессия",
  "Ошибка: Недействительный сеанс",
])("recognizes %s on a legacy login page", (title) => {
  expect(() => {
    checkLoginPage(`<html><title>${title}</title></html>`);
  }).toThrow(expect.objectContaining({ kind: "sessionExpired" }));
});

it("detects Russian invalid-contest body text even with a generic title, while preferring contest links", async () => {
  const send = vi
    .fn<Transport["send"]>()
    .mockResolvedValueOnce(
      new Response("<html><title>eJudge</title><body><p>Ошибка: Неверный турнир</p></body></html>"),
    )
    .mockResolvedValueOnce(
      new Response(
        '<html><title>Invalid contest</title><body><a href="?contest_id=5">Invalid contest</a></body></html>',
      ),
    );
  const provider = createEjudgeProvider({ transport: { kind: "fetch", send } });
  expect((await provider.probe(instance)).contestList).toBe("no");
  expect((await provider.probe({ ...instance, entryPath: "/other/new-client" })).contestList).toBe(
    "yes",
  );
});
