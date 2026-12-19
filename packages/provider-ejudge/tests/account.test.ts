// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

import { problemId, type RetryCatalogStatus, type Transport } from "@better-judge/contract";

import { createEjudgeProvider } from "../src/index.ts";

const instance = { origin: "https://judge.example", entryPath: "/cgi-bin/new-client" };
const credentials = { login: "student", password: "fixture" };
const login = {
  ok: true,
  result: { SID: "aaaaaaaaaaaaaaaa", EJSID: "bbbbbbbbbbbbbbbb", user_id: 2, user_login: "student" },
};

const ok = (result: unknown) => Response.json({ ok: true, result });
// The catalog's rule: one request per attempt, no delay.
const once: RetryCatalogStatus = async (read) => await read();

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
    .mockResolvedValueOnce(new Response("<div class=main_phrase></div>"))
    .mockResolvedValueOnce(ok({ runs: [] }));
  const provider = createEjudgeProvider({
    transport: { kind: "fetch", send },
    shouldDeferAccountDiscovery: true,
  });
  const account = await provider.account.login(instance, credentials);
  await account.catalog.load();
  const session = await account.enter("2");
  expect(session.user.displayName).toBe("Student Name");
  await expect(session.status({ summary: { retry: once } })).resolves.toMatchObject({
    problems: [{ shortName: "02-4" }],
  });
  await session.runs({});
  const actions = () => send.mock.calls.map(([r]) => r.body?.get("action"));
  expect(actions()).toEqual([
    "login-json",
    "user-contests-json",
    "enter-contest-json",
    "contest-status-json",
    "main-page",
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
    )
    .mockResolvedValueOnce(new Response("", { status: 403 }));
  const provider = createEjudgeProvider({ transport: { kind: "fetch", send } });
  const account = await provider.account.login(instance, credentials);
  const controller = new AbortController();
  const first = account.catalog.load(controller.signal);
  controller.abort();
  await expect(first).rejects.toMatchObject({ name: "AbortError" });
  await expect(account.catalog.load()).resolves.toMatchObject([{ title: "Arrays" }]);
  expect(send).toHaveBeenCalledTimes(3);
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
    await session.status({ summary: { retry: once } });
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
  firstFailure,
  accountName = "Account JSON",
  childName = "Child JSON",
  hasContests = () => true,
}: {
  mainPage: () => Promise<Response> | Response;
  firstFailure?: "enter" | "status";
  accountName?: string;
  childName?: string;
  hasContests?: () => boolean;
}) {
  const enter = (id: number) =>
    id === 2 && firstFailure === "enter"
      ? Response.json({ ok: false, error: { symbol: "ERR_PERMISSION_DENIED" } })
      : ok({
          ...login.result,
          user_name: childName,
          contest_id: id,
          SID: id === 2 ? "cccccccccccccccc" : "dddddddddddddddd",
        });
  const status = (sid: null | string) => {
    if (sid === "dddddddddddddddd") {
      return ok({ contest: { id: 3, name: "Loops" } });
    }
    return firstFailure === "status"
      ? Response.json({ ok: false, error: { symbol: "ERR_INV_SESSION" } })
      : ok({ contest: { id: 2, name: "Arrays [A]" } });
  };
  const catalog = () =>
    ok({
      contests: hasContests()
        ? [
            { id: 2, name: "Arrays [A]" },
            { id: 3, name: "Loops" },
          ]
        : [],
    });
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
        return ok({ ...login.result, user_name: accountName, ...(id > 0 && { contest_id: id }) });
      }

      case "user-contests-json": {
        return catalog();
      }

      case "enter-contest-json": {
        return enter(id);
      }

      case "contest-status-json": {
        return status(body.get("SID"));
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
        user: { id: "2", login: "student", displayName: "Stale HTML" },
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
    const sessions = await Promise.all([account?.enter("2"), account?.enter("3")]);
    expect(sessions.map((s) => s?.user.displayName)).toEqual([displayName, displayName]);
    expect(actions("main-page")).toHaveLength(1);
    expect(actions("main-page")[0]?.[0].body?.get("SID")).toBe("cccccccccccccccc");
    expect(actions("enter-contest-json").map(([r]) => r.body?.get("contest_id"))).toEqual([
      "2",
      "3",
    ]);
    expect(actions("contest-status-json")).toHaveLength(2);
    expect(actions("logout")).toHaveLength(0);
    expect(actions("view-clars")).toHaveLength(0);
  },
);

it.each(["enter", "status"] as const)(
  "uses the first readable contest when the first %s fails",
  async (firstFailure) => {
    const { provider, actions } = nameFixture({
      firstFailure,
      mainPage: () =>
        new Response('<div class="main_phrase">Student Name [Loops]: Contest status</div>'),
    });
    const account = await provider.account.login(instance, credentials);
    expect(account.user.displayName).toBe("Student Name");
    expect(actions("enter-contest-json").map(([r]) => r.body?.get("contest_id"))).toEqual([
      "2",
      "3",
    ]);
    expect(actions("main-page")).toHaveLength(1);
    expect(actions("main-page")[0]?.[0].body?.get("SID")).toBe("dddddddddddddddd");
    await expect(account.enter("3")).resolves.toMatchObject({
      user: { displayName: "Student Name" },
    });
    expect(actions("enter-contest-json")).toHaveLength(2);
  },
);

it.each([403, 503, "expired"] as const)(
  "uses the account JSON when main-page returns %s",
  async (failure) => {
    const { provider, actions } = nameFixture({
      mainPage: () =>
        failure === "expired"
          ? Response.json({ ok: false, error: { symbol: "ERR_INV_SESSION" } })
          : new Response("", { status: failure }),
    });
    const account = await provider.account.login(instance, credentials);
    expect(account.user.displayName).toBe("Account JSON");
    await expect(account.enter(failure === "expired" ? "3" : "2")).resolves.toMatchObject({
      user: { displayName: "Account JSON" },
    });
    expect(actions("enter-contest-json")).toHaveLength(failure === "expired" ? 2 : 1);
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

it.each([
  { header: "", accountName: "Account JSON", childName: "Child JSON", name: "Account JSON" },
  {
    header: "student [Arrays [A]]: Contest status",
    accountName: "Account JSON",
    childName: "Child JSON",
    name: "Account JSON",
  },
  { header: " [Arrays [A]]: Contest status", accountName: "", childName: "", name: "student" },
])("falls back for a header $header", async ({ header, accountName, childName, name }) => {
  const { provider, actions } = nameFixture({
    accountName,
    childName,
    mainPage: () => new Response(`<div class="main_phrase">${header}</div>`),
  });
  const account = await provider.account.login(instance, credentials);
  expect(account.user.displayName).toBe(name);
  await expect(account.enter("2")).resolves.toMatchObject({ user: { displayName: name } });
  expect(actions("main-page")).toHaveLength(1);
  expect(actions("enter-contest-json")).toHaveLength(1);
  expect(actions("logout")).toHaveLength(0);
});

it.each(["login", "restore"] as const)(
  "uses only fresh JSON with an empty %s catalog and resolves a later entry",
  async (entry) => {
    let isAvailable = false;
    const { provider, actions } = nameFixture({
      hasContests: () => isAvailable,
      mainPage: () =>
        new Response('<div class="main_phrase">Fresh HTML [Arrays [A]]: Contest status</div>'),
    });
    const account = await (entry === "login"
      ? provider.account.login(instance, credentials)
      : provider.account.restore?.(instance));
    expect(account?.user.displayName).toBe(entry === "login" ? "Account JSON" : "student");
    await expect(account?.catalog.load()).resolves.toEqual([]);
    expect(actions("main-page")).toHaveLength(0);
    expect(actions("enter-contest-json")).toHaveLength(0);
    isAvailable = true;
    await expect(account?.catalog.load()).resolves.toHaveLength(2);
    const children = await Promise.all([account?.enter("2"), account?.enter("3")]);
    expect(children.map((child) => child?.user.displayName)).toEqual(["Fresh HTML", "Fresh HTML"]);
    expect(account?.user.displayName).toBe("Fresh HTML");
    expect(actions("main-page")).toHaveLength(1);
    expect(actions("enter-contest-json")).toHaveLength(2);
  },
);

it("uses fresh child JSON on restore when the HTML name is missing", async () => {
  const { provider, actions } = nameFixture({ mainPage: () => new Response("") });
  const account = await provider.account.restore?.(instance);
  expect(account?.user.displayName).toBe("Child JSON");
  await expect(account?.enter("2")).resolves.toMatchObject({ user: { displayName: "Child JSON" } });
  expect(actions("login-json")).toHaveLength(0);
  expect(actions("main-page")).toHaveLength(1);
  expect(actions("enter-contest-json")).toHaveLength(1);
});

it("preserves the password-change error from main-page", async () => {
  const { provider, actions } = nameFixture({
    mainPage: () =>
      new Response(
        `<form>
      <input type="password" name="oldpasswd">
      <input type="password" name="newpasswd1">
      <input type="password" name="newpasswd2">
    </form>`,
        { status: 403 },
      ),
  });
  await expect(provider.account.login(instance, credentials)).rejects.toMatchObject({
    kind: "forbidden",
    message: "forbidden (PASSWORD_CHANGE_REQUIRED)",
    cause: "password change required",
  });
  expect(actions("main-page")).toHaveLength(1);
  expect(actions("enter-contest-json")).toHaveLength(1);
});

it("reads the catalog summary of an eagerly opened session with one request", async () => {
  const problem = { id: 4, short_name: "4" };
  const status = { contest: { id: 2, is_started: true }, problems: [problem] };
  const send = vi.fn<Transport["send"]>(async (request) => {
    await Promise.resolve();
    const action = request.body?.get("action");
    const results = {
      "login-json": { ...login.result, contest_id: 2 },
      "contest-status-json": status,
      "problem-status-json": {
        problem,
        problem_status: { is_viewable: true, is_submittable: true },
      },
    };
    return typeof action === "string" && Object.hasOwn(results, action)
      ? Response.json({ ok: true, result: results[action as keyof typeof results] })
      : new Response("", { status: 403 });
  });
  const provider = createEjudgeProvider({ transport: { kind: "fetch", send } });
  const session = await provider.login({ instance, contestId: "2" }, credentials);
  const actions = () => send.mock.calls.map(([r]) => r.body?.get("action"));
  // Opening without deferred discovery reads every problem and the legacy pages.
  expect(session.hasDeferredDiscovery).toBeUndefined();
  expect(actions()).toContain("problem-status-json");
  const before = actions().length;

  await expect(session.status({ summary: { retry: once } })).resolves.toMatchObject({
    problems: [{ shortName: "4" }],
  });
  expect(actions().slice(before)).toEqual(["contest-status-json"]);
});

it("delegates the catalog's initial status retry without entering again or retrying below it", async () => {
  const send = vi
    .fn<Transport["send"]>()
    .mockResolvedValueOnce(Response.json(login))
    .mockResolvedValueOnce(ok({ contests: [] }))
    .mockResolvedValueOnce(ok({ ...login.result, contest_id: 2, SID: "cccccccccccccccc" }))
    .mockResolvedValueOnce(
      new Response("fixture reply", { status: 503, headers: { "Retry-After": "3" } }),
    )
    .mockResolvedValueOnce(ok({ contest: { id: 2 } }))
    .mockResolvedValueOnce(new Response("<div class=main_phrase></div>"))
    .mockResolvedValueOnce(ok({ contest: { id: 2 } }));
  const provider = createEjudgeProvider({
    transport: { kind: "fetch", send },
    shouldDeferAccountDiscovery: true,
  });
  const account = await provider.account.login(instance, credentials);
  const retryStatus: RetryCatalogStatus = async (read) => {
    await expect(read()).rejects.toMatchObject({
      kind: "protocol",
      retryable: true,
      httpStatus: 503,
      retryAfterMs: 3000,
    });
    return await read();
  };
  const session = await account.enter("2", { retryCatalogStatus: retryStatus });
  const recordRead = vi.fn();
  const readWithBudget: RetryCatalogStatus = async (read) => {
    recordRead();
    return await read();
  };
  await expect(session.status({ summary: { retry: readWithBudget } })).resolves.toMatchObject({
    ref: { contestId: "2" },
  });
  expect(recordRead).not.toHaveBeenCalled();
  await expect(session.status({ summary: { retry: readWithBudget } })).resolves.toMatchObject({
    ref: { contestId: "2" },
  });
  expect(recordRead).toHaveBeenCalledOnce();
  expect(send.mock.calls.map(([r]) => r.body?.get("action"))).toEqual([
    "login-json",
    "user-contests-json",
    "enter-contest-json",
    "contest-status-json",
    "contest-status-json",
    "main-page",
    "contest-status-json",
  ]);
  expect(send.mock.calls[3]?.[0].isReadOnly).toBe(true);
  expect(send.mock.calls[4]?.[0].isReadOnly).toBe(true);
  expect(send.mock.calls[2]?.[0].isReadOnly).toBeUndefined();
});
