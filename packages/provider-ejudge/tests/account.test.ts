// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

import { problemId, type Transport } from "@better-judge/contract";

import { createEjudgeProvider } from "../src/index.ts";

const instance = { origin: "https://judge.example", entryPath: "/cgi-bin/new-client" };
const credentials = { login: "student", password: "fixture" };
const login = {
  ok: true,
  result: { SID: "aaaaaaaaaaaaaaaa", EJSID: "bbbbbbbbbbbbbbbb", user_id: 2, user_login: "student" },
};

const ok = (result: unknown) => Response.json({ ok: true, result });

it("accepts the exact malformed empty registration catalog without another request", async () => {
  const send = vi
    .fn<Transport["send"]>()
    .mockResolvedValueOnce(Response.json(login))
    .mockResolvedValueOnce(new Response('{\n  "ok": true,\n  "result": {\n}\n'));
  const provider = createEjudgeProvider({ transport: { kind: "fetch", send } });
  const account = await provider.account.login(instance, credentials);

  await expect(account.catalog.load()).resolves.toEqual([]);
  expect(send).toHaveBeenCalledTimes(2);
  const [request] = send.mock.calls[0] ?? [];
  expect(request?.url).toBe("https://judge.example/cgi-bin/new-register");
  expect(request?.body?.has("contest_id")).toBe(false);
});

it("rejects a truncated nonempty catalog and releases the unaccepted account", async () => {
  const send = vi
    .fn<Transport["send"]>()
    .mockResolvedValueOnce(Response.json(login))
    .mockResolvedValueOnce(new Response('{"ok":true,"result":{"contests":[{"id":10,"name":"X"}]'))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  const provider = createEjudgeProvider({ transport: { kind: "fetch", send } });

  await expect(provider.account.login(instance, credentials)).rejects.toMatchObject({
    kind: "protocol",
  });
  expect(send.mock.calls.map(([request]) => request.body?.get("action"))).toEqual([
    "login-json",
    "user-contests-json",
    "logout",
  ]);
});

it("opens a catalog row without probing tasks or legacy pages, then reads official scores on entry", async () => {
  const problem = { id: 4, short_name: "02-4" };
  const status = { contest: { id: 2, is_started: true, score_system: 1 }, problems: [problem] };
  const send = vi
    .fn<Transport["send"]>()
    .mockResolvedValueOnce(ok({ ...login.result, user_name: "Student Name" }))
    .mockResolvedValueOnce(ok({ contests: [{ id: 2, name: "Arrays" }] }))
    .mockResolvedValueOnce(ok({ ...login.result, contest_id: 2, SID: "cccccccccccccccc" }))
    .mockResolvedValueOnce(ok(status))
    .mockResolvedValueOnce(ok({ runs: [] }));
  const provider = createEjudgeProvider({
    transport: { kind: "fetch", send },
    shouldDeferAccountDiscovery: true,
  });
  const account = await provider.account.login(instance, credentials);
  await account.catalog.load();
  const session = await account.enter("2");
  expect(session.user.displayName).toBe("Student Name");
  await expect(session.catalogStatus?.()).resolves.toMatchObject({
    problems: [{ shortName: "02-4" }],
  });
  await session.runs({});
  const actions = () => send.mock.calls.map(([r]) => r.body?.get("action"));
  expect(actions()).toEqual([
    "login-json",
    "user-contests-json",
    "enter-contest-json",
    "contest-status-json",
    "list-runs-json",
  ]);
  send
    .mockResolvedValueOnce(ok(status))
    .mockResolvedValueOnce(new Response("", { status: 403 }))
    .mockResolvedValueOnce(new Response("", { status: 403 }))
    .mockResolvedValueOnce(
      ok({
        problem: { ...problem, full_score: 75 },
        problem_status: { is_viewable: true, is_submittable: true, best_score: 34, best_run: 5 },
      }),
    )
    .mockResolvedValue(new Response("", { status: 403 }));
  await expect(session.status()).resolves.toMatchObject({
    problems: [{ shortName: "02-4" }],
  });
  expect(actions()).not.toContain("problem-status-json");
  await expect(session.problem(problemId("4"))).resolves.toMatchObject({
    bestScore: 34,
    fullScore: 75,
    bestRun: "5",
  });
  expect(actions()).toContain("standings");
  expect(actions()).toContain("view-clars");
  expect(actions()).not.toContain("view-problem-submit");
});

it("retains the validated catalog when the first observer unsubscribes immediately", async () => {
  const send = vi
    .fn<Transport["send"]>()
    .mockResolvedValueOnce(ok({ ...login.result, user_name: "Student Name" }))
    .mockResolvedValueOnce(
      Response.json({ ok: true, result: { contests: [{ id: 2, name: "Arrays" }] } }),
    );
  const provider = createEjudgeProvider({ transport: { kind: "fetch", send } });
  const account = await provider.account.login(instance, credentials);
  const controller = new AbortController();
  const first = account.catalog.load(controller.signal);
  controller.abort();
  await expect(first).rejects.toMatchObject({ name: "AbortError" });
  await expect(account.catalog.load()).resolves.toMatchObject([{ title: "Arrays" }]);
  expect(send).toHaveBeenCalledTimes(2);
});

it.each(["account", "login", "restore"] as const)(
  "skips standings discovery for an adapted instance via %s",
  async (entry) => {
    const ref = { instance, contestId: "2" };
    const user = { id: "2", login: "student", displayName: "student" };
    const send = vi.fn<Transport["send"]>(async (request) => {
      await Promise.resolve();
      const action = request.body?.get("action") ?? new URL(request.url).searchParams.get("action");
      const results = {
        "login-json": { ...login.result, contest_id: 2 },
        "enter-contest-json": { ...login.result, contest_id: 2, SID: "cccccccccccccccc" },
        "user-contests-json": { contests: [{ id: 2, name: "Fixture" }] },
        "contest-status-json": { contest: { id: 2, is_started: true }, problems: [] },
      };
      return typeof action === "string" && Object.hasOwn(results, action)
        ? Response.json({ ok: true, result: results[action as keyof typeof results] })
        : new Response("", { status: 403 });
    });
    const provider = createEjudgeProvider({
      transport: { kind: "fetch", send },
      shouldDeferAccountDiscovery: true,
      shouldSkipStandings: (target) => target.origin === instance.origin,
    });
    const enter = {
      account: async () => await (await provider.account.login(instance, credentials)).enter("2"),
      login: async () => await provider.login(ref, credentials),
      restore: async () => await provider.restoreSession({ ref, user, pair: login.result }),
    };
    const session = await enter[entry]();
    await session.catalogStatus?.();
    await session.status();
    await session.status();
    const actions = send.mock.calls.map(
      ([r]) => r.body?.get("action") ?? new URL(r.url).searchParams.get("action"),
    );
    expect(actions).toContain("view-clars");
    expect(actions).not.toContain("standings");
    expect(session.standings).toBeUndefined();
  },
);

function nameFixture({
  mainPage,
  isFirstUnavailable = false,
}: {
  mainPage: () => Promise<Response> | Response;
  isFirstUnavailable?: boolean;
}) {
  const enter = (id: number) =>
    id === 2 && isFirstUnavailable
      ? Response.json({ ok: false, error: { symbol: "ERR_PERMISSION_DENIED" } })
      : ok({ ...login.result, user_name: "student", contest_id: id, SID: "cccccccccccccccc" });
  const send = vi.fn<Transport["send"]>(async (request) => {
    await Promise.resolve();
    const body = request.body instanceof URLSearchParams ? request.body : new URLSearchParams();
    const action = body.get("action") ?? "";
    if (action === "main-page") {
      return await mainPage();
    }
    const id = Number(body.get("contest_id"));
    switch (action) {
      case "login-json": {
        return ok({ ...login.result, user_name: "student", ...(id > 0 && { contest_id: id }) });
      }

      case "user-contests-json": {
        return ok({
          contests: [
            { id: 2, name: "Arrays [A]" },
            { id: 3, name: "Loops" },
          ],
        });
      }

      case "enter-contest-json": {
        return enter(id);
      }

      case "contest-status-json": {
        return ok({ contest: { id: 2, name: "Arrays [A]" } });
      }

      case "logout": {
        return ok({});
      }

      default: {
        return new Response("", { status: 403 });
      }
    }
  });
  const stage = vi.fn();
  const provider = createEjudgeProvider({
    transport: { kind: "fetch", send },
    shouldDeferAccountDiscovery: true,
    accountSnapshots: {
      load: () => ({
        instance,
        pair: login.result,
        user: { id: "2", login: "student", displayName: "student" },
      }),
      stage,
      forget: vi.fn(),
    },
  });
  const actions = (action: string) =>
    send.mock.calls.filter(([r]) => r.body?.get("action") === action);
  return { provider, stage, actions };
}

it.each(["login", "restore"] as const)(
  "resolves the display name before the first %s catalog and shares it with parallel entries",
  async (entry) => {
    const { provider, stage, actions } = nameFixture({
      mainPage: () =>
        new Response(
          '<div class="main_phrase">Student&nbsp; &amp; Friend [Arrays [A]]: Состояние контеста</div>',
        ),
    });
    const account = await (entry === "login"
      ? provider.account.login(instance, credentials)
      : provider.account.restore?.(instance));
    const displayName = "Student  & Friend";
    expect(account?.user.displayName).toBe(displayName);
    expect(stage).toHaveBeenCalledWith(expect.objectContaining({ user: account?.user }));
    await expect(account?.catalog.load()).resolves.toHaveLength(2);
    const sessions = await Promise.all([account?.enter("2"), account?.enter("2")]);
    expect(sessions.map((s) => s?.user.displayName)).toEqual([displayName, displayName]);
    expect(actions("main-page")).toHaveLength(1);
    expect(actions("main-page")[0]?.[0].body?.get("SID")).toBe("cccccccccccccccc");
    expect(actions("view-clars")).toHaveLength(0);
  },
);

it("uses the first contest that accepts the account", async () => {
  const { provider, actions } = nameFixture({
    isFirstUnavailable: true,
    mainPage: () =>
      new Response('<div class="main_phrase">Student Name [Loops]: Contest status</div>'),
  });
  const account = await provider.account.login(instance, credentials);
  expect(account.user.displayName).toBe("Student Name");
  expect(actions("enter-contest-json").map(([r]) => r.body?.get("contest_id"))).toEqual(["2", "3"]);
  expect(actions("main-page")).toHaveLength(1);
});

it.each([403, 503, "expired"] as const)(
  "continues with the account login after optional main-page failure %s",
  async (failure) => {
    const { provider, actions } = nameFixture({
      mainPage: () =>
        failure === "expired"
          ? Response.json({ ok: false, error: { symbol: "ERR_INV_SESSION" } })
          : new Response("", { status: failure }),
    });
    const account = await provider.account.login(instance, credentials);
    expect(account.user.displayName).toBe("student");
    await expect(account.enter("2")).resolves.toMatchObject({ user: { displayName: "student" } });
    expect(actions("main-page")).toHaveLength(1);
  },
);

it("discards a cancelled name lookup and releases both unaccepted sessions", async () => {
  const controller = new AbortController();
  const { provider, actions, stage } = nameFixture({
    mainPage: () => {
      controller.abort();
      return new Response(
        '<div class="main_phrase">Student Name [Arrays [A]]: Contest status</div>',
      );
    },
  });
  await expect(
    provider.account.login(instance, credentials, controller.signal),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(stage).not.toHaveBeenCalled();
  expect(actions("logout").map(([r]) => r.body?.get("SID"))).toEqual([
    "cccccccccccccccc",
    "aaaaaaaaaaaaaaaa",
  ]);
});

it.each(["login", "restore"] as const)(
  "resolves the participant header on direct %s",
  async (entry) => {
    const { provider, actions } = nameFixture({
      mainPage: () =>
        new Response('<div class="main_phrase">Student Name [Arrays [A]]: Contest status</div>'),
    });
    const ref = { instance, contestId: "2" };
    const session =
      entry === "login"
        ? await provider.login(ref, credentials)
        : await provider.restoreSession({
            ref,
            pair: login.result,
            user: { id: "2", login: "student", displayName: "student" },
          });
    expect(session.user.displayName).toBe("Student Name");
    expect(actions("main-page")).toHaveLength(1);
  },
);
