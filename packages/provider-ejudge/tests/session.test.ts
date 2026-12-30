// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { languageId, problemId, runId, type Transport } from "@better-judge/contract";
import { createEjudgeProvider } from "@better-judge/provider-ejudge";

import { disabledClars, disabledStandings } from "./legacy-fixtures.ts";

const ref = {
  instance: { origin: "https://judge.invalid", entryPath: "/cgi-bin/new-client" },
  contestId: "1",
};
const credentials = { login: "student", password: "example" };
const tokens = { SID: "aaaaaaaaaaaaaaaa", EJSID: "bbbbbbbbbbbbbbbb" };
const login = () =>
  Response.json({
    ok: true,
    result: {
      ...tokens,
      user_id: 1,
      user_login: credentials.login,
      user_name: "Student Name",
      contest_id: 1,
    },
  });
const a = { id: 1, short_name: "A" };
const b = { id: 2, short_name: "B" };
const first = problemId("1");
const second = problemId("2");
const gcc = languageId("2");
const ok = (result: unknown) => Response.json({ ok: true, result });
function running(...problems: (typeof a)[]) {
  return ok({
    contest: { id: 1, is_started: true },
    compilers: [{ id: 2, short_name: "gcc" }],
    problems,
  });
}

function details(problem: typeof a, next?: number) {
  return ok({
    problem,
    problem_status: {
      is_viewable: true,
      is_submittable: true,
      deadline: 100,
      next_soft_deadline: next,
    },
  });
}

function fixture() {
  const send = vi.fn<Transport["send"]>().mockResolvedValueOnce(login());
  const provider = createEjudgeProvider({
    transport: {
      kind: "fetch",
      send: async (req, signal) => {
        const action = req.body?.get("action");
        if (action === "main-page") {
          return new Response("");
        }
        if (action === "standings" || action === "view-clars") {
          return new Response(action === "standings" ? disabledStandings : disabledClars);
        }
        return await send(req, signal);
      },
    },
  });
  return { send, provider, actions: () => send.mock.calls.map(([r]) => r.body?.get("action")) };
}

const unavailable = () => Response.json({ ok: false, error: { symbol: "ERR_INV_VARIANT" } });

describe("participant session", () => {
  it("isolates unassigned variants while exposing errors on direct reads", async () => {
    const { send, provider, actions } = fixture();

    send
      .mockResolvedValueOnce(running(a, b))
      .mockResolvedValueOnce(details(a))
      .mockResolvedValueOnce(unavailable());
    const session = await provider.login(ref, credentials);
    send
      .mockResolvedValueOnce(details(a))
      .mockResolvedValueOnce(unavailable())
      .mockResolvedValueOnce(ok({ runs: [] }))
      .mockResolvedValueOnce(details(a))
      .mockResolvedValueOnce(unavailable());
    await expect(session.problem(first)).resolves.toMatchObject({ languages: [gcc] });
    await expect(session.problem(second)).rejects.toThrow("protocol (ERR_INV_VARIANT)");
    await expect(session.runs({})).resolves.toEqual([]);
    await expect(session.deadlines?.load()).resolves.toMatchObject([
      { problemId: first, at: 100_000 },
    ]);
    expect(actions()).not.toContain("logout");
  });

  it.each([
    { code: "ERR_SOURCE_VIEW_DISABLED", isReread: true },
    { code: "ERR_SOURCE_NONEXISTANT", isReread: false },
  ])("reads a source again only after its view was opened ($code)", async ({ code, isReread }) => {
    const { send, provider, actions } = fixture();
    send.mockResolvedValueOnce(running(a)).mockResolvedValueOnce(details(a));
    const session = await provider.login(ref, credentials);
    const row = { run_id: 15, prob_id: 1, run_time: 1 };
    const status = (run: object) => ok({ run: { ...row, ...run } });
    const text = () => new Response("int x;", { headers: { "content-type": "text/plain" } });
    const minimal = { status: 98, is_minimal_report: true };
    send
      .mockResolvedValueOnce(status(minimal))
      .mockResolvedValueOnce(Response.json({ ok: false, error: { symbol: code } }))
      .mockResolvedValueOnce(status({ status: 0 }))
      .mockResolvedValueOnce(status({ status: 0, is_src_enabled: true }));
    if (isReread) {
      send.mockResolvedValueOnce(text());
    }
    send.mockResolvedValueOnce(status({ status: 0, is_src_enabled: true }));
    const before = actions().length;
    const sources = [];
    for (let read = 0; read < 4; read += 1) {
      const { source, sourceError } = await session.run(runId("15"));
      expect(sourceError).toBeUndefined();
      sources.push(source);
    }
    const opened = isReread ? "int x;" : undefined;
    expect(sources).toEqual([undefined, undefined, opened, opened]);
    expect(
      actions()
        .slice(before)
        .filter((action) => action === "download-run"),
    ).toHaveLength(isReread ? 2 : 1);
  });

  it("does not ask for a source that the run status hides", async () => {
    const { send, provider, actions } = fixture();
    send.mockResolvedValueOnce(running(a)).mockResolvedValueOnce(details(a));
    const session = await provider.login(ref, credentials);
    send.mockResolvedValueOnce(ok({ run: { run_id: 15, prob_id: 1, run_time: 1, status: 0 } }));
    const run = await session.run(runId("15"));
    expect(run.verdict.kind).toBe("OK");
    expect(run).not.toHaveProperty("source");
    expect(run).not.toHaveProperty("sourceError");
    expect(actions().at(-1)).toBe("run-status-json");
  });

  it("refreshes languages and deadlines when a contest starts", async () => {
    const { send, provider } = fixture();
    send.mockResolvedValueOnce(ok({ contest: { id: 1, is_started: false } }));
    const session = await provider.login(ref, credentials);
    expect(session.customRun).toBeUndefined();
    expect(session.deadlines).toBeUndefined();
    send
      .mockResolvedValueOnce(running(a, b))
      .mockResolvedValueOnce(details(a))
      .mockResolvedValueOnce(details(b))
      .mockResolvedValueOnce(details(a))
      .mockResolvedValueOnce(details(a))
      .mockResolvedValueOnce(details(b));
    await session.status();
    await expect(session.problem(first)).resolves.toMatchObject({ languages: [gcc] });
    await expect(session.deadlines?.load()).resolves.toHaveLength(2);
    send.mockResolvedValueOnce(ok({ contest: { id: 1, is_stopped: true } }));
    await session.status();
    expect(session.deadlines).toBeUndefined();
  });

  it("ignores soft deadlines and keeps only the hard deadline on reload", async () => {
    const { send, provider } = fixture();
    send
      .mockResolvedValueOnce(running(a))
      .mockResolvedValueOnce(details(a, 20))
      .mockResolvedValueOnce(details(a, 40));
    const session = await provider.login(ref, credentials);
    const notes = await session.deadlines?.load();
    expect(notes?.map((n) => n.at)).toEqual([100_000]);
  });

  it("propagates an expired session from the discovery requests", async () => {
    const { send, provider, actions } = fixture();
    send
      .mockResolvedValueOnce(running(a))
      .mockResolvedValueOnce(Response.json({ ok: false, error: { symbol: "ERR_INV_SESSION" } }))
      .mockResolvedValueOnce(ok({}));
    await expect(provider.login(ref, credentials)).rejects.toMatchObject({
      kind: "sessionExpired",
    });
    expect(actions().at(-1)).toBe("logout");
  });

  it("attempts logout with both tokens when cancelled while decoding login", async () => {
    const controller = new AbortController();
    const response = login();
    const read = response.text.bind(response);
    vi.spyOn(response, "text").mockImplementation(async () => {
      const body = await read();
      controller.abort();
      return body;
    });
    const send = vi
      .fn<Transport["send"]>()
      .mockResolvedValueOnce(response)
      .mockRejectedValueOnce(new TypeError("disconnected"));
    const provider = createEjudgeProvider({ transport: { kind: "fetch", send } });
    await expect(provider.login(ref, credentials, controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(send).toHaveBeenCalledTimes(2);
    const [request, signal] = send.mock.calls[1] ?? [];
    expect(request?.body?.get("action")).toBe("logout");
    expect(request?.body?.get("SID")).toBe(tokens.SID);
    expect(request?.body?.get("EJSID")).toBe(tokens.EJSID);
    expect(signal?.aborted).not.toBe(true);
  });

  it.each([
    [429, "rateLimited"],
    [403, "forbidden"],
    [404, "notFound"],
  ] as const)("reports HTTP %i with a gateway JSON body", async (status, kind) => {
    const { send, provider } = fixture();
    send
      .mockResolvedValueOnce(running())
      .mockResolvedValueOnce(Response.json({ message: "gateway" }, { status }));
    const session = await provider.login(ref, credentials);
    await expect(session.runs({})).rejects.toThrow(`${kind} (HTTP ${status})`);
  });

  it("polls a submission without downloading its source a second time", async () => {
    const { send, provider, actions } = fixture();
    const run = { run_id: 15, prob_id: 1, run_time: 1, is_src_enabled: true };
    const source = "print(42)\n";
    send
      .mockResolvedValueOnce(running())
      .mockResolvedValueOnce(ok({ run: { ...run, status: 96 } }))
      .mockResolvedValueOnce(new Response(source, { headers: { "content-type": "text/plain" } }))
      .mockResolvedValueOnce(ok({ run: { ...run, status: 0 } }));
    const session = await provider.login(ref, credentials);
    await expect(session.run(runId("15"))).resolves.toMatchObject({ source });
    await expect(session.run(runId("15"))).resolves.toMatchObject({
      source,
      verdict: { kind: "OK" },
    });
    expect(actions().slice(2)).toEqual(["run-status-json", "download-run", "run-status-json"]);
  });

  it.each([
    [403, "forbidden"],
    [503, "protocol"],
  ] as const)(
    "keeps the verdict on download-run HTTP %i and recovers the source without re-login",
    async (status, kind) => {
      const { send, provider } = fixture();
      const run = { run_id: 15, prob_id: 1, run_time: 1, status: 0, is_src_enabled: true };
      const source = "print(42)\n";
      send
        .mockResolvedValueOnce(running())
        .mockResolvedValueOnce(ok({ run }))
        .mockResolvedValueOnce(new Response("gateway failure", { status }))
        .mockResolvedValueOnce(ok({ run }))
        .mockResolvedValueOnce(new Response(source, { headers: { "content-type": "text/plain" } }));
      const session = await provider.login(ref, credentials);
      const firstRead = await session.run(runId("15"));
      expect(firstRead).toMatchObject({
        verdict: { kind: "OK" },
        sourceError: {
          kind,
          httpStatus: status,
          requestDiagnostic: { operation: "download-run", status },
        },
      });
      expect(firstRead.source).toBeUndefined();
      const secondRead = await session.run(runId("15"));
      expect(secondRead).toMatchObject({ verdict: { kind: "OK" }, source });
      expect(secondRead.sourceError).toBeUndefined();
    },
  );

  it("excludes runs previously read through session.run from duplicate recovery", async () => {
    const { send, provider, actions } = fixture();
    const nowSec = Math.floor(Date.now() / 1000);
    const run = {
      run_id: 7,
      prob_id: 1,
      lang_id: 2,
      status: 0,
      run_time: nowSec,
      run_time_us: nowSec * 1_000_000,
    };
    send
      .mockResolvedValueOnce(running())
      .mockResolvedValueOnce(Response.json({ ok: true, server_time: nowSec, result: { run } }))
      .mockResolvedValueOnce(
        Response.json({
          ok: false,
          server_time: nowSec,
          error: { num: 82, symbol: "ERR_DUPLICATE_SUBMIT" },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          ok: true,
          server_time: nowSec,
          result: { runs: [{ run_id: 7, prob_id: 1, status: 0, run_time: nowSec }] },
        }),
      );
    const session = await provider.login(ref, credentials);
    await session.run(runId("7"), { includeSource: false });
    await expect(
      session.submit({ problemId: first, languageId: gcc, source: "print(1)\n" }),
    ).rejects.toMatchObject({
      message: "protocol (ERR_DUPLICATE_SUBMIT)",
      userMessage: "Такое же решение уже отправлено раньше, повторная посылка не создана",
    });
    expect(actions().slice(2)).toEqual(["run-status-json", "submit-run", "list-runs-json"]);
  });

  it("posts both tokens for get-file and returns only the binary payload", async () => {
    const { send, provider } = fixture();
    const header = new TextEncoder().encode(
      'Content-type: image/png\nContent-Disposition: attachment; filename="diagram.png"\n\n',
    );
    const bytes = Uint8Array.of(137, 80, 78, 71, 0, 255, 10, 10);
    send.mockResolvedValueOnce(running()).mockResolvedValueOnce(
      new Response(new Uint8Array([...header, ...bytes]), {
        headers: { "content-type": "text/json" },
      }),
    );
    const session = await provider.login(ref, credentials);
    const file = await session.attachment(first, "diagram.png");
    const request = send.mock.lastCall?.[0];
    expect(request?.headers).toBeUndefined();
    expect(request?.body?.get("json")).toBe("1");
    expect(request?.body?.get("SID")).toBe(tokens.SID);
    expect(request?.body?.get("EJSID")).toBe(tokens.EJSID);
    expect(file.type).toBe("image/png");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
  });
});

it.each([4, 30])(
  "only fetches contest status on consecutive reads with %i problems",
  async (count) => {
    const { send, provider, actions } = fixture();
    const problems = Array.from({ length: count }, (_, n) => ({
      id: n + 1,
      short_name: String(n + 1),
    }));
    // eslint-disable-next-line @typescript-eslint/require-await -- The transport returns inline responses without I/O.
    send.mockImplementation(async ({ body }) => {
      const action = body?.get("action");
      if (action === "contest-status-json") {
        return running(...problems);
      }
      if (action === "problem-status-json") {
        const id = Number(body?.get("problem"));
        return details({ id, short_name: String(id) });
      }
      throw new Error("Unexpected request");
    });
    const session = await provider.login(ref, credentials);
    expect(send).toHaveBeenCalledTimes(2 + count);
    expect(actions()).not.toContain("view-problem-submit");
    const counts = [];
    for (let i = 0; i < 2; i++) {
      send.mockClear();
      await session.status();
      counts.push(actions().length);
    }
    expect(counts).toEqual([1, 1]);
    expect(actions()).toEqual(["contest-status-json"]);
  },
);

it("expires problem observations even under frequent status reads", async () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(10_000);
  try {
    const { send, provider } = fixture();
    send
      .mockResolvedValueOnce(running(a))
      .mockResolvedValueOnce(details(a))
      .mockResolvedValueOnce(running(a))
      .mockResolvedValueOnce(running(a))
      .mockResolvedValueOnce(details(a));
    const session = await provider.login(ref, credentials);
    clock.mockReturnValue(14_000);
    await session.status();
    expect(send).toHaveBeenCalledTimes(4);
    clock.mockReturnValue(15_000);
    await session.status();
    expect(send).toHaveBeenCalledTimes(6);
  } finally {
    clock.mockRestore();
  }
});

it("retries only incomplete problems", async () => {
  const { send, provider, actions } = fixture();
  send
    .mockResolvedValueOnce(running(a, b))
    .mockResolvedValueOnce(details(a))
    .mockResolvedValueOnce(new Response("", { status: 503 }));
  const session = await provider.login(ref, credentials);
  send.mockClear();
  send.mockResolvedValueOnce(running(a, b)).mockResolvedValueOnce(details(b));
  await session.status();
  expect(actions()).toEqual(["contest-status-json", "problem-status-json"]);
});

it("rechecks submission deadlines at a known deadline using the fresh server clock", async () => {
  const { send, provider } = fixture();
  const status = (time: number) =>
    Response.json({
      ok: true,
      server_time: time,
      result: { contest: { id: 1, is_started: true }, problems: [a] },
    });
  send
    .mockResolvedValueOnce(status(98))
    .mockResolvedValueOnce(details(a))
    .mockResolvedValueOnce(status(99))
    .mockResolvedValueOnce(status(100))
    .mockResolvedValueOnce(
      ok({ problem: a, problem_status: { is_viewable: true, is_submittable: false } }),
    );
  const session = await provider.login(ref, credentials);
  expect((await session.status()).serverTime).toBe(99_000);
  expect(session.deadlines).toBeDefined();
  expect((await session.status()).serverTime).toBe(100_000);
  expect(session.deadlines).toBeUndefined();
});

it("does not publish a cancelled refresh or defer its retry", async () => {
  const { send, provider } = fixture();
  const controller = new AbortController();
  const pending = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<undefined>();
  send
    .mockResolvedValueOnce(running(a))
    .mockResolvedValueOnce(details(a))
    .mockResolvedValueOnce(running(a))
    .mockImplementationOnce(async () => {
      started.resolve(undefined);
      return await pending.promise;
    });
  const session = await provider.login(ref, credentials);
  const refresh = session.refreshProblemCapabilities({ signal: controller.signal });
  await started.promise;
  controller.abort();
  pending.resolve(details(a));
  await expect(refresh).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(session.deadlines).toBeDefined();
  send
    .mockResolvedValueOnce(running(a))
    .mockResolvedValueOnce(
      ok({ problem: a, problem_status: { is_viewable: true, is_submittable: false } }),
    );

  await session.status();
  expect(session.deadlines).toBeUndefined();
});

it("honors a forced refresh even if an earlier read finishes while fetching status", async () => {
  const { send, provider } = fixture();
  const older = Promise.withResolvers<Response>();
  const newer = Promise.withResolvers<Response>();
  send
    .mockResolvedValueOnce(running())
    .mockReturnValueOnce(older.promise)
    .mockReturnValueOnce(newer.promise)
    .mockResolvedValueOnce(details(a))
    .mockResolvedValueOnce(
      ok({ problem: a, problem_status: { is_viewable: true, is_submittable: false } }),
    );

  const session = await provider.login(ref, credentials);
  const firstRead = session.status();
  const refresh = session.refreshProblemCapabilities();
  older.resolve(running(a));
  await firstRead;
  expect(session.deadlines).toBeDefined();
  newer.resolve(running(a));
  await refresh;
  expect(session.deadlines).toBeUndefined();
});

it("recovers deadline discovery without changing the contest", async () => {
  const { send, provider } = fixture();
  send.mockResolvedValueOnce(running(a)).mockResolvedValueOnce(new Response("", { status: 503 }));
  const session = await provider.login(ref, credentials);
  expect(session.deadlines).toBeUndefined();
  send.mockResolvedValueOnce(running(a)).mockResolvedValueOnce(details(a));
  await session.status();
  expect(session.deadlines).toBeDefined();
});

it("keeps a late discovery from installing stale capabilities or deadlines", async () => {
  const { send, provider } = fixture();
  send.mockResolvedValueOnce(running());
  const session = await provider.login(ref, credentials);
  const started = Promise.withResolvers<undefined>();
  const pending = Promise.withResolvers<Response>();
  send.mockResolvedValueOnce(running(a)).mockImplementationOnce(async () => {
    started.resolve(undefined);
    return await pending.promise;
  });
  const slow = session.status();
  await started.promise;
  send.mockResolvedValueOnce(running(b)).mockResolvedValueOnce(details(b));
  await session.status();
  pending.resolve(details(a));
  expect((await slow).problems.map((p) => p.id)).toEqual([second]);
  send.mockResolvedValueOnce(details(b));
  await expect(session.deadlines?.load()).resolves.toMatchObject([{ problemId: second }]);
});

it("returns deadlines from the loaded snapshot if the problem list changes meanwhile", async () => {
  const { send, provider } = fixture();
  send.mockResolvedValueOnce(running(a)).mockResolvedValueOnce(details(a));
  const session = await provider.login(ref, credentials);
  const pending = Promise.withResolvers<Response>();
  send.mockReturnValueOnce(pending.promise);
  const old = session.deadlines?.load();
  send.mockResolvedValueOnce(running(b)).mockResolvedValueOnce(details(b));
  await session.status();
  pending.resolve(details(a, 30));
  expect((await old)?.map((n) => n.problemId)).toEqual([first]);
  send.mockResolvedValueOnce(details(b));
  await expect(session.deadlines?.load()).resolves.toMatchObject([{ problemId: second }]);
});

it("ignores an older status and its content type when the newer one already succeeded", async () => {
  const { send, provider } = fixture();
  send.mockResolvedValueOnce(running());
  const session = await provider.login(ref, credentials);
  const pending = Promise.withResolvers<Response>();
  send
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(ok({ contest: { id: 1, is_stopped: true } }));
  const slow = session.status();
  await session.status();
  pending.resolve(
    Response.json(
      { ok: true, result: { contest: { id: 1, is_started: true } } },
      {
        headers: { "content-type": "text/json" },
      },
    ),
  );
  expect((await slow).phase).toBe("finished");
  expect(provider.profile(ref.instance).contentType).toBe("yes");
});

it.each([
  [0, "binary"],
  [1, "points"],
] as const)("reuses discovery for the %s scoring snapshot", async (scoreSystem, expected) => {
  const { send, provider, actions } = fixture();
  send.mockResolvedValueOnce(running());
  const session = await provider.login(ref, credentials);
  send
    .mockResolvedValueOnce(ok({ contest: { id: 1, score_system: scoreSystem }, problems: [a] }))
    .mockResolvedValueOnce(
      ok({
        problem: { ...a, full_score: 75 },
        problem_status: {
          is_viewable: true,
          is_submittable: false,
          is_solved: false,
          best_score: 0,
          best_run: 0,
        },
      }),
    );
  expect(await session.status()).toMatchObject({
    scoreSystem: expected,
    problems: [{ id: first, solved: false, bestScore: 0, fullScore: 75, bestRun: runId("0") }],
  });
  expect(actions().filter((action) => action === "problem-status-json")).toHaveLength(1);
});
