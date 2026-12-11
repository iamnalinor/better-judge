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
    result: { ...tokens, user_id: 1, user_login: credentials.login, contest_id: 1 },
  });
const a = { id: 1, short_name: "A" };
const b = { id: 2, short_name: "B" };
const first = problemId("1");
const second = problemId("2");
const gcc = languageId("2");
const form = '<form><textarea name="text_form_input"></textarea></form>';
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
        if (action === "standings" || action === "view-clars") {
          return new Response(action === "standings" ? disabledStandings : disabledClars);
        }
        return await send(req, signal);
      },
    },
  });
  return { send, provider, actions: () => send.mock.calls.map(([r]) => r.body?.get("action")) };
}

describe("participant session", () => {
  it("isolates unassigned variants while exposing errors on direct reads", async () => {
    const { send, provider, actions } = fixture();
    const unavailable = () => Response.json({ ok: false, error: { symbol: "ERR_INV_VARIANT" } });
    send
      .mockResolvedValueOnce(running(a, b))
      .mockResolvedValueOnce(details(a))
      .mockResolvedValueOnce(unavailable())
      .mockResolvedValueOnce(new Response(form));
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

  it("refreshes languages, deadlines and per-problem input forms when a contest starts", async () => {
    const { send, provider } = fixture();
    send.mockResolvedValueOnce(ok({ contest: { id: 1, is_started: false } }));
    const session = await provider.login(ref, credentials);
    expect(session.customRun).toBeUndefined();
    expect(session.deadlines).toBeUndefined();
    send
      .mockResolvedValueOnce(running(a, b))
      .mockResolvedValueOnce(details(a))
      .mockResolvedValueOnce(details(b))
      .mockResolvedValueOnce(new Response("<form></form>"))
      .mockResolvedValueOnce(new Response(form))
      .mockResolvedValueOnce(details(a))
      .mockResolvedValueOnce(details(a))
      .mockResolvedValueOnce(details(b));
    await session.status();
    await expect(session.problem(first)).resolves.toMatchObject({ languages: [gcc] });
    await expect(session.deadlines?.load()).resolves.toHaveLength(2);
    const feature = session.customRun;
    expect(feature?.supports?.(first)).toBe(false);
    expect(feature?.supports?.(second)).toBe(true);
    send.mockClear();
    const input = { problemId: first, languageId: gcc, source: "code", stdin: "" };
    await expect(feature?.submit(input)).rejects.toMatchObject({ kind: "forbidden" });
    expect(send).not.toHaveBeenCalled();
    send.mockResolvedValueOnce(ok({ submit_id: 5 }));
    await expect(feature?.submit({ ...input, problemId: second })).resolves.toBe("5");
    send.mockResolvedValueOnce(ok({ contest: { id: 1, is_stopped: true } }));
    await session.status();
    expect(session.customRun).toBeUndefined();
    expect(session.deadlines).toBeUndefined();
    expect(feature?.supports?.(second)).toBe(false);
  });

  it("keeps all observed soft deadlines once even after the last tier", async () => {
    const { send, provider } = fixture();
    send
      .mockResolvedValueOnce(running(a))
      .mockResolvedValueOnce(details(a, 20))
      .mockResolvedValueOnce(new Response("unavailable", { status: 503 }))
      .mockResolvedValueOnce(details(a, 20))
      .mockResolvedValueOnce(details(a, 40))
      .mockResolvedValueOnce(details(a));
    const session = await provider.login(ref, credentials);
    await session.deadlines?.load();
    await session.deadlines?.load();
    const notes = await session.deadlines?.load();
    expect(notes?.map((n) => n.at).toSorted((x, y) => x - y)).toEqual([20_000, 40_000, 100_000]);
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
    const run = { run_id: 15, prob_id: 1, run_time: 1 };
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
      if (action === "view-problem-submit") {
        return new Response(form);
      }
      throw new Error("Unexpected request");
    });
    const session = await provider.login(ref, credentials);
    expect(send).toHaveBeenCalledTimes(2 + count * 2);
    const counts = [];
    for (let i = 0; i < 2; i++) {
      send.mockClear();
      await session.status();
      counts.push(actions().length);
    }
    expect(counts).toEqual([1, 1]);
    expect(actions()).toEqual(["contest-status-json"]);
    const last = problemId(String(count));
    expect(session.customRun?.supports?.(last)).toBe(true);
  },
);

it("expires problem observations even under frequent status reads", async () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(10_000);
  try {
    const { send, provider } = fixture();
    send
      .mockResolvedValueOnce(running(a))
      .mockResolvedValueOnce(details(a))
      .mockResolvedValueOnce(new Response("<form></form>"))
      .mockResolvedValueOnce(running(a))
      .mockResolvedValueOnce(running(a))
      .mockResolvedValueOnce(details(a))
      .mockResolvedValueOnce(new Response(form));
    const session = await provider.login(ref, credentials);
    clock.mockReturnValue(14_000);
    await session.status();
    expect(session.customRun).toBeUndefined();
    clock.mockReturnValue(15_000);
    await session.status();
    expect(session.customRun?.supports?.(first)).toBe(true);
  } finally {
    clock.mockRestore();
  }
});

it("retries only incomplete problems and keeps other confirmed forms", async () => {
  const { send, provider, actions } = fixture();
  send
    .mockResolvedValueOnce(running(a, b))
    .mockResolvedValueOnce(details(a))
    .mockResolvedValueOnce(new Response("", { status: 503 }))
    .mockResolvedValueOnce(new Response(form));
  const session = await provider.login(ref, credentials);
  send.mockClear();
  send
    .mockResolvedValueOnce(running(a, b))
    .mockResolvedValueOnce(details(b))
    .mockResolvedValueOnce(new Response(form));
  await session.status();
  expect(actions()).toEqual(["contest-status-json", "problem-status-json", "view-problem-submit"]);
  expect(session.customRun?.supports?.(first)).toBe(true);
  expect(session.customRun?.supports?.(second)).toBe(true);
});

it("rechecks custom input at a known deadline using the fresh server clock", async () => {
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
    .mockResolvedValueOnce(new Response(form))
    .mockResolvedValueOnce(status(99))
    .mockResolvedValueOnce(status(100))
    .mockResolvedValueOnce(
      ok({ problem: a, problem_status: { is_viewable: true, is_submittable: false } }),
    );
  const session = await provider.login(ref, credentials);
  expect((await session.status()).serverTime).toBe(99_000);
  expect(session.customRun).toBeDefined();
  expect((await session.status()).serverTime).toBe(100_000);
  expect(session.customRun).toBeUndefined();
});

it("does not publish a cancelled refresh or defer its retry", async () => {
  const { send, provider } = fixture();
  const controller = new AbortController();
  const pending = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<undefined>();
  send
    .mockResolvedValueOnce(running(a))
    .mockResolvedValueOnce(details(a))
    .mockResolvedValueOnce(new Response(form))
    .mockResolvedValueOnce(running(a))
    .mockResolvedValueOnce(details(a))
    .mockImplementationOnce(async () => {
      started.resolve(undefined);
      return await pending.promise;
    });
  const session = await provider.login(ref, credentials);
  const refresh = session.refreshProblemCapabilities(controller.signal);
  await started.promise;
  controller.abort();
  pending.resolve(new Response(""));
  await expect(refresh).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(session.customRun).toBeDefined();
  send
    .mockResolvedValueOnce(running(a))
    .mockResolvedValueOnce(details(a))
    .mockResolvedValueOnce(new Response(""));
  await session.status();
  expect(session.customRun).toBeUndefined();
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
    .mockResolvedValueOnce(new Response(form))
    .mockResolvedValueOnce(details(a))
    .mockResolvedValueOnce(new Response(""));
  const session = await provider.login(ref, credentials);
  const firstRead = session.status();
  const refresh = session.refreshProblemCapabilities();
  older.resolve(running(a));
  await firstRead;
  expect(session.customRun).toBeDefined();
  newer.resolve(running(a));
  await refresh;
  expect(session.customRun).toBeUndefined();
});

it("rechecks unavailable problems and forms even without a phase or ID change", async () => {
  const { send, provider } = fixture();
  const unavailable = () => new Response("busy", { status: 503 });
  send
    .mockResolvedValueOnce(running(a, b))
    .mockResolvedValueOnce(unavailable())
    .mockResolvedValueOnce(details(b))
    .mockResolvedValueOnce(unavailable());
  const session = await provider.login(ref, credentials);
  expect(session.customRun).toBeUndefined();
  send
    .mockResolvedValueOnce(running(a, b))
    .mockResolvedValueOnce(details(a))
    .mockResolvedValueOnce(details(b))
    .mockResolvedValueOnce(new Response(form))
    .mockResolvedValueOnce(new Response(form));
  await session.status();
  const feature = session.customRun;
  expect(feature?.supports?.(first)).toBe(true);
  expect(feature?.supports?.(second)).toBe(true);
  send
    .mockResolvedValueOnce(running(a, b))
    .mockResolvedValueOnce(
      ok({ problem: a, problem_status: { is_viewable: true, is_submittable: false } }),
    )
    .mockResolvedValueOnce(details(b))
    .mockResolvedValueOnce(new Response("<form></form>"));
  await session.refreshProblemCapabilities();
  expect(feature?.supports?.(first)).toBe(false);
  expect(session.customRun).toBeUndefined();
});

it("recovers deadline discovery without changing the contest", async () => {
  const { send, provider } = fixture();
  send.mockResolvedValueOnce(running(a)).mockResolvedValueOnce(new Response("", { status: 503 }));
  const session = await provider.login(ref, credentials);
  expect(session.deadlines).toBeUndefined();
  send
    .mockResolvedValueOnce(running(a))
    .mockResolvedValueOnce(details(a))
    .mockResolvedValueOnce(new Response(form));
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
  send
    .mockResolvedValueOnce(running(b))
    .mockResolvedValueOnce(details(b))
    .mockResolvedValueOnce(new Response("<form></form>"));
  await session.status();
  send.mockResolvedValueOnce(new Response(form));
  pending.resolve(details(a));
  expect((await slow).problems.map((p) => p.id)).toEqual([second]);
  expect(session.customRun).toBeUndefined();
  send.mockResolvedValueOnce(details(b));
  await expect(session.deadlines?.load()).resolves.toMatchObject([{ problemId: second }]);
});

it("returns deadlines from the loaded snapshot if the problem list changes meanwhile", async () => {
  const { send, provider } = fixture();
  send
    .mockResolvedValueOnce(running(a))
    .mockResolvedValueOnce(details(a))
    .mockResolvedValueOnce(new Response(form));
  const session = await provider.login(ref, credentials);
  const pending = Promise.withResolvers<Response>();
  send.mockReturnValueOnce(pending.promise);
  const old = session.deadlines?.load();
  send
    .mockResolvedValueOnce(running(b))
    .mockResolvedValueOnce(details(b))
    .mockResolvedValueOnce(new Response(form));
  await session.status();
  pending.resolve(details(a, 30));
  expect((await old)?.map((n) => n.problemId)).toEqual([first, first]);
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

it("retains confirmed custom input during a temporary form failure, but drops it on denial", async () => {
  const { send, provider } = fixture();
  send
    .mockResolvedValueOnce(running(a))
    .mockResolvedValueOnce(details(a))
    .mockResolvedValueOnce(new Response(form));
  const session = await provider.login(ref, credentials);
  send
    .mockResolvedValueOnce(running(a))
    .mockResolvedValueOnce(details(a))
    .mockResolvedValueOnce(new Response("", { status: 503 }));
  await session.refreshProblemCapabilities();
  expect(session.customRun?.supports?.(first)).toBe(true);
  send
    .mockResolvedValueOnce(running(a))
    .mockResolvedValueOnce(details(a))
    .mockResolvedValueOnce(new Response("", { status: 403 }));
  await session.status();
  expect(session.customRun).toBeUndefined();
});

it.each([
  [0, "acm"],
  [1, "kirov"],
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
