// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { languageId, problemId, runId, type Transport } from "@better-judge/contract";
import { createEjudgeProvider } from "@better-judge/provider-ejudge";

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
  const provider = createEjudgeProvider({ transport: { kind: "fetch", send } });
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
