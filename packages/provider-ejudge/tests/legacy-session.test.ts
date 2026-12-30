// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import {
  capabilitiesOf,
  type HttpResponse,
  languageId,
  problemId,
  type Transport,
} from "@better-judge/contract";

import { createEjudgeProvider } from "../src/index.ts";
import { legacyPage } from "../src/legacy/page.ts";
import { disabledClars, disabledStandings } from "./legacy-fixtures.ts";

const SID = "11aa55aa77aa99aa";
const EJSID = "22bb55bb77bb99bb";
const instance = { origin: "https://judge.invalid", entryPath: "/cgi-bin/new-client" };
const ref = { instance, contestId: "1" };
const credentials = { login: "student", password: "example" };
const startedAtMs = 1_000_000_000_000;
const status = {
  contest: { id: 1, is_virtual: true, start_time: startedAtMs / 1000 },
  compilers: [],
  problems: [{ id: 1, short_name: "A", long_name: "A+B" }],
};
const loginResult = (user_id: number, user_login: string, user_name: string) => ({
  SID,
  EJSID,
  user_id,
  user_login,
  user_name,
  contest_id: 1,
});
const problemStatus = {
  ok: true,
  result: {
    problem: { id: 1, short_name: "A" },
    problem_status: { is_viewable: true, is_submittable: true },
  },
};

const standingsPage = `<table width="100%" class="standings">
<tr><th class="st_place">Place</th><th class="st_team">User</th><th class="st_prob">A</th>
<th class="st_total">Solved</th><th class="st_score">Score</th></tr>
<tr><td class="st_place">1</td><td class="st_team">alice</td>
<td class="st_prob"><b>2</b> (1)</td><td class="st_total">1</td><td class="st_score">2</td></tr>
</table>
<a href="${instance.origin}${instance.entryPath}?SID=${SID}&amp;action=2">Info</a>`;
const clarRow = `<tr><td class="b1">9</td><td class="b1">U</td><td class="b1">0:00:10</td>
<td class="b1">9</td><td class="b1">alice</td><td class="b1"><b>judges</b></td>
<td class="b1">A: Hi</td>
<td class="b1"><a href="${instance.origin}${instance.entryPath}?SID=${SID}&amp;action=39&amp;clar_id=9">View</a></td></tr>`;
const clarsPage = (rows: string) => `<table><tr><td id="probNavTaskArea"><div><table class="table">
<tr><th class="b1">Clar ID</th><th class="b1">Flags</th><th class="b1">Time</th><th class="b1">Size</th>
<th class="b1">From</th><th class="b1">To</th><th class="b1">Subject</th><th class="b1">View</th></tr>${rows}</table>
<p><a href="${instance.origin}${instance.entryPath}?SID=${SID}&amp;action=142&amp;all_clars=1">View all</a></p></div></td></tr></table>`;
const clarPage = `<h2>Message #9</h2>
<table class="table-14">
<tr><td>Number:</td><td>9</td></tr>
<tr><td>Time:</td><td>0:00:10</td></tr>
<tr><td>Size:</td><td>22</td></tr>
<tr><td>Sender:</td><td>alice</td></tr>
<tr><td>To:</td><td>judges</td></tr>
<tr><td>Subject:</td><td>A: Hi</td></tr>
</table>
<hr/>
<pre class="message">Subject: A: Hi

Please clarify.
</pre>`;
const entry = `${instance.origin}${instance.entryPath}`;
/** A reply over the inert page/JSON text, mirroring the transport's HttpResponse shape. */
function replyOf(markup: string, contentType: string): HttpResponse {
  const res = new Response(markup, { headers: { "content-type": contentType } });
  return {
    status: res.status,
    url: entry,
    headers: res.headers,
    text: async () => await res.text(),
    bytes: async () => new Uint8Array(await res.arrayBuffer()),
  };
}
const jsonReply = (value: unknown): HttpResponse =>
  replyOf(JSON.stringify(value), "application/json");
function actionOf(request: Parameters<Transport["send"]>[0]): string {
  const action = request.body?.get("action");
  return typeof action === "string" ? action : "";
}
const htmlPage = (markup: string): HttpResponse =>
  replyOf(`<html><body>${markup}</body></html>`, "text/html");

function isUnauthenticatedPage(request: Parameters<Transport["send"]>[0]): boolean {
  return (
    ["standings", "view-clars", "view-clar"].includes(actionOf(request)) &&
    (request.method !== "POST" ||
      request.body?.get("json") !== "1" ||
      request.body.get("SID") !== SID ||
      request.body.get("EJSID") !== EJSID)
  );
}

/** Replies for a stand that serves the given legacy pages to one seeded participant. */
function standWith(
  pages: { standings: string; clars: number | string; clar: string },
  options: {
    names?: string[];
    problem?: () => unknown;
    contest?: {
      id: number;
      is_virtual: boolean;
      start_time?: number;
      scheduled_start_time?: number;
      is_started?: boolean;
      is_stopped?: boolean;
      is_frozen?: boolean;
    };
  } = {},
) {
  const { names, contest = status.contest } = options;
  const nextLogin = () => {
    const name = names === undefined ? "alice" : (names.shift() ?? "alice");
    return jsonReply({
      ok: true,
      result: loginResult(name === "alice" ? 7 : 8, credentials.login, name),
    });
  };

  const pageReply = (action: string) => {
    const pageByAction: Record<string, number | string> = {
      standings: pages.standings === "" ? disabledStandings : pages.standings,
      "view-clar": pages.clar,
      "view-clars": pages.clars === "" ? disabledClars : pages.clars,
    };
    const page = pageByAction[action] ?? "";
    return typeof page === "number" ? new Response("Gateway", { status: page }) : htmlPage(page);
  };

  const route = (request: Parameters<Transport["send"]>[0]): HttpResponse => {
    const action = actionOf(request);
    if (action === "login-json") {
      return nextLogin();
    }
    if (action === "contest-status-json") {
      return jsonReply({ ok: true, result: { ...status, contest } });
    }
    if (action === "problem-status-json") {
      return jsonReply(options.problem?.() ?? problemStatus);
    }
    if (action === "logout") {
      return jsonReply({ ok: true });
    }

    if (action === "submit-run") {
      return jsonReply({ ok: true, result: { run_id: 7 } });
    }
    if (isUnauthenticatedPage(request)) {
      return jsonReply({ ok: false, error: { symbol: "ERR_INV_SESSION" } });
    }
    return pageReply(action);
  };
  const send = vi.fn<Transport["send"]>(
    // eslint-disable-next-line @typescript-eslint/require-await -- The stand computes replies synchronously; only HttpResponse reads are async.
    async (request) => route(request),
  );
  const judge = createEjudgeProvider({ transport: { kind: "fetch", send } });
  return { judge, send };
}

function cancelAtInbox(send: ReturnType<typeof standWith>["send"]): AbortSignal {
  const controller = new AbortController();
  const original = send.getMockImplementation();
  send.mockImplementation(async (request, signal) => {
    if (actionOf(request) === "view-clars") {
      controller.abort();
    }
    if (original === undefined) {
      throw new Error("Missing transport");
    }
    return await original(request, signal);
  });
  return controller.signal;
}

function delayNext(send: ReturnType<typeof standWith>["send"], action: string) {
  const started = Promise.withResolvers<AbortSignal | undefined>();
  const response = Promise.withResolvers<HttpResponse>();
  const original = send.getMockImplementation();
  if (original === undefined) {
    throw new Error("Missing transport");
  }
  send.mockImplementation(async (request, signal) => {
    if (actionOf(request) !== action) {
      return await original(request, signal);
    }
    send.mockImplementation(original);
    started.resolve(signal);
    return await response.promise;
  });
  return {
    started: started.promise,
    finish: (markup: string) => {
      response.resolve(htmlPage(markup));
    },
  };
}

describe("legacy discovery", () => {
  it.each(["standings", "view-clars"])(
    "bounds login even when %s ignores abort",
    async (action) => {
      vi.useFakeTimers();
      try {
        const { judge, send } = standWith({ standings: "", clars: "", clar: "" });
        const pending = delayNext(send, action);
        const login = judge.login(ref, credentials);
        const signal = await pending.started;
        await vi.advanceTimersByTimeAsync(5000);
        expect(signal?.aborted).toBe(true);
        const session = await login;
        expect(capabilitiesOf(session)).toMatchObject({
          standings: action === "standings",
          clars: action === "view-clars",
        });
        pending.finish(disabledStandings);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("does not advertise or fetch DOM-dependent pages without a document", async () => {
    const { judge, send } = standWith({ standings: standingsPage, clars: clarsPage(""), clar: "" });
    vi.stubGlobal("document", undefined);
    try {
      const session = await judge.login(ref, credentials);
      await session.status();
      expect(capabilitiesOf(session)).toMatchObject({ standings: false, clars: false });
      expect(send.mock.calls.map(([r]) => actionOf(r))).not.toContain("standings");
      expect(send.mock.calls.map(([r]) => actionOf(r))).not.toContain("view-clars");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rechecks missing pages after expiry without polling HTML on every status", async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      const pages = { standings: "", clars: "", clar: "" };
      const { judge, send } = standWith(pages);
      const session = await judge.login(ref, credentials);
      pages.standings = standingsPage;
      pages.clars = clarsPage("");
      send.mockClear();
      await session.status();
      const baseline = ["contest-status-json", "problem-status-json"];
      expect(send.mock.calls.map(([r]) => actionOf(r))).toEqual(baseline);
      clock.mockReturnValue(now + 61_000);
      await session.status();
      expect(capabilitiesOf(session)).toMatchObject({ standings: true, clars: true });
      send.mockClear();
      clock.mockReturnValue(now + 122_000);
      await session.status();
      expect(send.mock.calls.map(([r]) => actionOf(r))).toEqual(baseline);
    } finally {
      clock.mockRestore();
    }
  });

  it("keeps the newest phase and both features when an earlier refresh finishes last", async () => {
    const contest = { ...status.contest, is_started: false, is_stopped: false };
    const pages = { standings: "", clars: "", clar: "" };
    const { judge, send } = standWith(pages, { contest });
    const session = await judge.login(ref, credentials);
    const pending = delayNext(send, "standings");
    contest.is_started = true;
    const slow = session.status();
    await pending.started;
    contest.is_stopped = true;
    pages.standings = standingsPage;
    pages.clars = clarsPage("");
    await session.status();
    pending.finish(disabledStandings);
    expect((await slow).phase).toBe("finished");
    expect(capabilitiesOf(session)).toMatchObject({ standings: true, clars: true });
  });

  it.each(["standings", "view-clars"])(
    "ignores an older disabled %s read after a new phase",
    async (action) => {
      const contest = { ...status.contest, is_started: true, is_stopped: false };
      const { judge, send } = standWith(
        { standings: standingsPage, clars: clarsPage(""), clar: "" },
        { contest },
      );
      const session = await judge.login(ref, credentials);
      const pending = delayNext(send, action);
      const slow = action === "standings" ? session.standings?.load() : session.clars?.list();
      await pending.started;
      contest.is_stopped = true;
      await session.status();
      pending.finish(action === "standings" ? disabledStandings : disabledClars);
      await expect(slow).rejects.toMatchObject({ kind: "forbidden" });
      expect(capabilitiesOf(session)).toMatchObject({ standings: true, clars: true });
    },
  );

  it.each([disabledStandings, "unexpected"])(
    "orders shared verdicts even after a late page (%#)",
    async (markup) => {
      const { judge, send } = standWith({ standings: standingsPage, clars: "", clar: "" });
      const pending = delayNext(send, "standings");
      const slow = judge.login(ref, credentials);
      await pending.started;
      expect((await judge.login(ref, credentials)).standings).toBeDefined();
      pending.finish(markup);
      await slow;
      send.mockClear();
      expect((await judge.login(ref, credentials)).standings).toBeDefined();
      expect(send.mock.calls.map(([r]) => actionOf(r))).not.toContain("standings");
    },
  );
});

describe("legacy feature wiring", () => {
  it("authenticates all three legacy actions using the POST body", async () => {
    const { judge, send } = standWith({
      standings: standingsPage,
      clars: clarsPage(clarRow),
      clar: clarPage,
    });
    const session = await judge.login(ref, credentials);
    await session.clars?.list();
    await session.clars?.read("9");
    const calls = send.mock.calls
      .map(([request]) => request)
      .filter((request) => ["standings", "view-clars", "view-clar"].includes(actionOf(request)));
    expect(calls.map((request) => actionOf(request))).toEqual([
      "standings",
      "view-clars",
      "view-clars",
      "view-clar",
    ]);
    for (const request of calls) {
      expect(request.method).toBe("POST");
      expect(request.body?.get("json")).toBe("1");
      expect(request.body?.get("SID")).toBe(SID);
      expect(request.body?.get("EJSID")).toBe(EJSID);
      expect(new Headers(request.headers).has("cookie")).toBe(false);
    }
    expect(calls[2]?.body?.get("all_clars")).toBe("1");
    expect(session.standings).toBeDefined();
    expect(session.clars).toBeDefined();
    expect(capabilitiesOf(session)).toMatchObject({ standings: true, clars: true });
  });

  it("loads standings with the current phase and the self row", async () => {
    const { judge } = standWith({ standings: standingsPage, clars: "", clar: "" });
    const session = await judge.login(ref, credentials);
    const feature = session.standings;
    if (feature === undefined) {
      throw new Error("Missing standings feature");
    }
    const standings = await feature.load();
    expect(standings.frozen).toBe(false);
    expect(standings.virtual).toBe(true);
    expect(standings.rows[0]).toMatchObject({ displayName: "alice", isCurrentUser: true });
    expect(standings.rows[0]?.cells).toEqual([
      { problemId: "1", verdict: { kind: "OK" }, score: 2 },
    ]);
  });

  it("reports frozen standings even after the contest stops, and forwards cancellation", async () => {
    const { judge, send } = standWith(
      { standings: standingsPage, clars: "", clar: "" },
      { contest: { ...status.contest, is_started: true, is_stopped: true, is_frozen: true } },
    );
    const session = await judge.login(ref, credentials);
    const signal = new AbortController().signal;
    expect((await session.status()).phase).toBe("finished");
    send.mockClear();
    await expect(session.standings?.load(signal)).resolves.toMatchObject({ frozen: true });
    expect(send.mock.calls.map(([req, passed]) => [actionOf(req), passed])).toEqual([
      ["contest-status-json", signal],
      ["standings", signal],
    ]);
  });

  it.each(["standings", "clars"] as const)(
    "reports unexpected %s markup on direct reads and keeps the session usable",
    async (page) => {
      const { judge, send } = standWith({
        standings: "",
        clars: "",
        clar: "",
        [page]: "<main>Under maintenance</main>",
      });
      const session = await judge.login(ref, credentials);
      const read = page === "standings" ? session.standings?.load() : session.clars?.list();
      await expect(read).rejects.toMatchObject({ kind: "protocol" });
      await expect(
        session.submit({
          problemId: problemId("1"),
          languageId: languageId("2"),
          source: "code",
        }),
      ).resolves.toEqual({ runId: "7" });
      expect(send.mock.calls.map(([req]) => actionOf(req))).not.toContain("logout");
    },
  );

  it("isolates HTTP errors and retries on the next clarification request", async () => {
    const pages: Parameters<typeof standWith>[0] = {
      standings: standingsPage,
      clars: 503,
      clar: "",
    };
    const { judge } = standWith(pages);
    const session = await judge.login(ref, credentials);
    await expect(session.standings?.load()).resolves.toHaveProperty("rows");
    await expect(session.clars?.list()).rejects.toThrow("protocol (HTTP 503)");
    pages.clars = clarsPage("");
    await expect(session.clars?.list()).resolves.toMatchObject({ messages: [] });
  });

  it("still closes an expired session even alongside a local page error", async () => {
    const { judge, send } = standWith({
      standings: "unknown",
      clars: '<form><input type="password"></form>',
      clar: "",
    });
    await expect(judge.login(ref, credentials)).rejects.toMatchObject({ kind: "sessionExpired" });
    expect(send.mock.calls.map(([req]) => actionOf(req)).at(-1)).toBe("logout");
  });

  it("closes a cancelled login during a legacy probe", async () => {
    const { judge, send } = standWith({ standings: "", clars: "", clar: "" });
    await expect(judge.login(ref, credentials, cancelAtInbox(send))).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(send.mock.calls.map(([req]) => actionOf(req)).at(-1)).toBe("logout");
  });

  it("retries a cancelled phase change probe on the next refresh", async () => {
    const contest = { ...status.contest, is_started: false };
    const pages = { standings: "", clars: "", clar: "" };
    const { judge, send } = standWith(pages, { contest });
    const session = await judge.login(ref, credentials);
    contest.is_started = true;
    pages.clars = clarsPage("");
    await expect(session.status({ signal: cancelAtInbox(send) })).rejects.toMatchObject({
      name: "AbortError",
    });
    await session.status();
    expect(session.clars).toBeDefined();
  });

  it("clears the feature when the judge explicitly disables the inbox after login", async () => {
    const pages = { standings: "", clars: clarsPage(""), clar: "" };
    const { judge } = standWith(pages);
    const session = await judge.login(ref, credentials);
    pages.clars = "";
    await expect(session.clars?.list()).rejects.toMatchObject({ kind: "forbidden" });
    expect(session.clars).toBeUndefined();
  });

  it("checks the participant header when login returns only the login as display name", async () => {
    const table = standingsPage.replace(">alice<", ">student<");
    const { judge } = standWith(
      {
        standings: `<div class="main_phrase">Alex Smith [1]: Standings</div><div class="l14"><h2>Standings</h2>${table}</div>`,
        clars: "",
        clar: "",
      },
      { names: ["student"] },
    );
    const session = await judge.login(ref, credentials);
    await expect(session.standings?.load()).resolves.toMatchObject({
      rows: [{ displayName: "student", isCurrentUser: false }],
    });
  });

  it("reads a table with stand_table_attr inside the standings area", async () => {
    const custom = standingsPage.replace('class="standings"', 'class="school"');
    const { judge } = standWith({
      standings: `<div class="l14"><h2>Standings</h2><table><tr><th>Title</th></tr></table>${custom}</div>`,
      clars: "",
      clar: "",
    });
    const session = await judge.login(ref, credentials);
    await expect(session.standings?.load()).resolves.toMatchObject({
      rows: [{ displayName: "alice" }],
    });
  });

  it("uses the actual start for existing clarification handles after a status refresh", async () => {
    const contest = { id: 1, is_virtual: true, is_started: false, scheduled_start_time: 123 };
    const pages = { standings: "", clars: clarsPage(""), clar: clarPage };
    const { judge } = standWith(pages, { contest });
    const session = await judge.login(ref, credentials);
    const feature = session.clars;
    pages.clars = clarsPage(clarRow);
    await expect(feature?.list()).resolves.toMatchObject({
      messages: [{ serverTime: { text: "0:00:10" } }],
    });
    Object.assign(contest, { is_started: true, start_time: startedAtMs / 1000 });
    await session.status();
    const time = { sentAt: startedAtMs + 10_000 };
    await expect(feature?.list()).resolves.toMatchObject({ messages: [time] });
    await expect(feature?.read("9")).resolves.toMatchObject(time);
  });

  it.each(["Standings [not started]", "Положение [не начат]"])(
    "opens before the virtual start on the stock page %s and reprobes after the start",
    async (heading) => {
      const pages = {
        standings: `<div class="l14"><h2>${heading}</h2></div>`,
        clars: "",
        clar: "",
      };
      const contest = { ...status.contest, is_started: false };
      const { judge } = standWith(pages, { contest });
      const session = await judge.login(ref, credentials);
      expect(session.standings).toBeUndefined();
      contest.is_started = true;
      pages.standings = standingsPage;
      pages.clars = clarsPage("");
      expect((await session.status()).phase).toBe("running");
      expect(capabilitiesOf(session)).toMatchObject({ standings: true, clars: true });
      await expect(session.standings?.load()).resolves.toHaveProperty("rows");
    },
  );

  it("rejects a not-started standings page when the status says the contest is running", async () => {
    const { judge } = standWith(
      {
        standings: '<div class="l14"><h2>Standings [not started]</h2></div>',
        clars: "",
        clar: "",
      },
      { contest: { ...status.contest, is_started: true } },
    );
    await expect((await judge.login(ref, credentials)).standings?.load()).rejects.toMatchObject({
      kind: "protocol",
    });
  });

  it("rejects unexpected content alongside the pre-start heading", async () => {
    const { judge } = standWith(
      {
        standings: '<div class="l14"><h2>Standings [not started]</h2>Maintenance</div>',
        clars: "",
        clar: "",
      },
      { contest: { ...status.contest, is_started: false } },
    );
    await expect((await judge.login(ref, credentials)).standings?.load()).rejects.toMatchObject({
      kind: "protocol",
    });
  });

  it("uses the latest problem maximum from the session without loading problem details", async () => {
    let maximum: number | undefined = 9;
    const { judge, send } = standWith(
      { standings: standingsPage, clars: "", clar: "" },
      {
        problem: () => ({
          ...problemStatus,
          result: {
            ...problemStatus.result,
            problem: { ...problemStatus.result.problem, full_score: maximum },
          },
        }),
      },
    );
    const session = await judge.login(ref, credentials);
    send.mockClear();
    await expect(session.standings?.load()).resolves.toMatchObject({
      problems: [{ id: "1", shortName: "A", fullScore: 9 }],
      rows: [{ score: 2, cells: [{ score: 2, verdict: { kind: "OK" } }] }],
    });
    expect(send.mock.calls.map(([request]) => actionOf(request))).toEqual([
      "contest-status-json",
      "standings",
    ]);
    maximum = undefined;
    await session.problem(problemId("1"));
    expect((await session.standings?.load())?.problems[0]).not.toHaveProperty("fullScore");
    maximum = 20;
    await session.problem(problemId("1"));
    expect((await session.standings?.load())?.problems[0]?.fullScore).toBe(20);
    maximum = 0;
    const nextSession = await judge.login(ref, credentials);
    expect((await nextSession.standings?.load())?.problems[0]).not.toHaveProperty("fullScore");
  });

  it("opens standings when the team column uses custom attributes", async () => {
    const { judge } = standWith({
      standings: standingsPage.replaceAll("st_team", "team"),
      clars: "",
      clar: "",
    });
    const session = await judge.login(ref, credentials);
    await expect(session.standings?.load()).resolves.toMatchObject({
      rows: [{ displayName: "alice", isCurrentUser: true }],
    });
  });

  it("keeps login working when standings contain an unsupported column", async () => {
    const { judge } = standWith({
      standings: standingsPage.replaceAll("st_prob", "custom"),
      clars: "",
      clar: "",
    });
    const session = await judge.login(ref, credentials);
    await expect(session.standings?.load()).rejects.toMatchObject({ kind: "protocol" });
  });

  it.each([
    { title: "Standings [2025-01-01 00:00:00, frozen]", flag: {}, expected: true },
    { title: "Положение участников [окончено, заморожено]", flag: {}, expected: true },
    { title: "Standings [over, frozen]", flag: { is_frozen: false }, expected: false },
    { title: "Standings [over]", flag: {}, expected: false },
  ])(
    "uses the frozen marker in $title only if the flag is absent",
    async ({ title, flag, expected }) => {
      const pages = {
        standings: `<div class="l14"><h2>${title}</h2>${standingsPage}</div>`,
        clars: "",
        clar: "",
      };
      const { judge } = standWith(pages, { contest: { ...status.contest, ...flag } });
      const session = await judge.login(ref, credentials);
      await expect(session.standings?.load()).resolves.toMatchObject({ frozen: expected });
    },
  );

  it("keeps the subject and body with the judge's local wall-clock text", async () => {
    const text = "2026-12-06 20:57:36";
    const { judge } = standWith({
      standings: "",
      clars: clarsPage(clarRow.replace("0:00:10", () => text)),
      clar: clarPage.replace("0:00:10", () => text),
    });
    const session = await judge.login(ref, credentials);
    const summary = { id: "9", problemId: "1", subject: "Hi", serverTime: { text } };
    await expect(session.clars?.list()).resolves.toMatchObject({ messages: [summary] });
    await expect(session.clars?.read("9")).resolves.toEqual({
      ...summary,
      body: "Please clarify.\n",
    });
  });

  it("lists and reads clarifications anchored to the contest start", async () => {
    const { judge } = standWith({ standings: "", clars: clarsPage(clarRow), clar: clarPage });
    const session = await judge.login(ref, credentials);
    const feature = session.clars;
    if (feature === undefined) {
      throw new Error("Missing clars feature");
    }
    expect(await feature.list()).toMatchObject({
      messages: [{ id: "9", subject: "Hi", sentAt: startedAtMs + 10_000 }],
    });
    expect(await feature.read("9")).toMatchObject({ id: "9", subject: "Hi" });
    await expect(feature.read("nine")).rejects.toMatchObject({ kind: "protocol" });
  });

  it("keeps session tokens out of every parsed model", async () => {
    const { judge } = standWith({
      standings: standingsPage,
      clars: clarsPage(clarRow),
      clar: clarPage,
    });
    const session = await judge.login(ref, credentials);
    const standings = JSON.stringify(await session.standings?.load());
    const clars = JSON.stringify([await session.clars?.list(), await session.clars?.read("9")]);
    for (const serialized of [standings, clars]) {
      expect(serialized).toBeTruthy();
      expect(serialized).not.toContain(SID);
      expect(serialized).not.toContain(EJSID);
    }
  });

  it("omits both features when the stand serves neither page", async () => {
    const { judge } = standWith({ standings: "", clars: "", clar: "" });
    const session = await judge.login(ref, credentials);
    expect(session.standings).toBeUndefined();
    expect(session.clars).toBeUndefined();
    expect(capabilitiesOf(session)).toMatchObject({ standings: false, clars: false });
  });

  it("keeps an empty message list while the feature stays present", async () => {
    const { judge } = standWith({ standings: "", clars: clarsPage(""), clar: "" });
    const session = await judge.login(ref, credentials);
    expect(session.clars).toBeDefined();
    await expect(session.clars?.list()).resolves.toMatchObject({ messages: [] });
  });

  it("rejects a standings page that loses its table between probe and load", async () => {
    const pages = { standings: standingsPage, clars: "", clar: "" };
    const { judge } = standWith(pages);
    const session = await judge.login(ref, credentials);
    const feature = session.standings;
    pages.standings = "broken";
    await expect(feature?.load()).rejects.toMatchObject({ kind: "protocol" });
  });

  it("reuses explicit unavailability across logins and probes again after expiry", async () => {
    const clock = vi.spyOn(Date, "now");
    const now = Date.now();
    clock.mockReturnValue(now);
    try {
      const pages = { standings: "", clars: "", clar: "" };
      const { judge, send } = standWith(pages);
      expect((await judge.login(ref, credentials)).standings).toBeUndefined();
      pages.standings = standingsPage;
      send.mockClear();
      expect((await judge.login(ref, credentials)).standings).toBeUndefined();
      expect(send.mock.calls.map(([req]) => actionOf(req))).not.toContain("standings");

      clock.mockReturnValue(now + 61_000);
      expect((await judge.login(ref, credentials)).standings).toBeDefined();
    } finally {
      clock.mockRestore();
    }
  });

  it("refreshes cached presence when a loaded page explicitly disables standings", async () => {
    const pages = { standings: standingsPage, clars: "", clar: "" };
    const { judge } = standWith(pages);
    const session = await judge.login(ref, credentials);
    pages.standings = "";
    await expect(session.standings?.load()).rejects.toMatchObject({ kind: "forbidden" });
    expect(session.standings).toBeUndefined();
    expect(capabilitiesOf(session).standings).toBe(false);
    expect((await judge.login(ref, credentials)).standings).toBeUndefined();
  });

  it("reprobes after unexpected markup and never caches it as unavailability", async () => {
    const pages = { standings: standingsPage, clars: "", clar: "" };
    const { judge } = standWith(pages);
    const session = await judge.login(ref, credentials);
    pages.standings = "<main>Under maintenance</main>";
    await expect(session.standings?.load()).rejects.toMatchObject({ kind: "protocol" });
    await expect((await judge.login(ref, credentials)).standings?.load()).rejects.toMatchObject({
      kind: "protocol",
    });
    pages.standings = standingsPage;
    expect((await judge.login(ref, credentials)).standings).toBeDefined();
  });

  it("reprobes after an unexpected successful JSON reply on load", async () => {
    const { judge, send } = standWith({ standings: standingsPage, clars: "", clar: "" });
    const session = await judge.login(ref, credentials);
    send.mockResolvedValueOnce(jsonReply({ ok: true, result: status }));
    send.mockResolvedValueOnce(jsonReply({ ok: true, result: {} }));
    await expect(session.standings?.load()).rejects.toMatchObject({ kind: "protocol" });
    send.mockClear();
    expect((await judge.login(ref, credentials)).standings).toBeDefined();
    expect(send.mock.calls.map(([req]) => actionOf(req))).toContain("standings");
  });

  it("caches standings availability per participant, never across users", async () => {
    // The queue hands out alice, alice, bob for the three logins below.
    const { judge, send } = standWith(
      { standings: standingsPage, clars: "", clar: "" },
      { names: ["alice", "alice", "bob"] },
    );
    const actions = () =>
      send.mock.calls.map(([request]) =>
        request.body instanceof URLSearchParams ? request.body.get("action") : "GET",
      );
    const first = await judge.login(ref, credentials);
    await first.logout();
    send.mockClear();
    const second = await judge.login(ref, credentials);
    expect(actions()).toEqual([
      "login-json",
      "contest-status-json",
      "problem-status-json",
      "main-page",
      "view-clars",
    ]);
    await second.logout();
    send.mockClear();
    const third = await judge.login(ref, credentials);
    expect(third.user.displayName).toBe("bob");
    expect(third.standings).toBeDefined();
    expect(actions()).toContain("standings");
  });
});

describe("legacy HTML response errors", () => {
  it("recognizes an expired session even when the JSON error omits the server clock", async () => {
    const response = Response.json({ ok: false, error: { symbol: "ERR_INV_SESSION" } });
    await expect(legacyPage(response, "view-clars")).rejects.toMatchObject({
      kind: "sessionExpired",
    });
  });

  it("uses the HTTP status for ordinary JSON from a rate-limiting gateway", async () => {
    const response = Response.json({ error: "Too many requests" }, { status: 429 });
    await expect(legacyPage(response, "standings")).rejects.toMatchObject({ kind: "rateLimited" });
  });

  it("keeps a bare HTTP 403 as forbidden", async () => {
    await expect(
      legacyPage(new Response("Denied", { status: 403 }), "view-clars"),
    ).rejects.toMatchObject({
      kind: "forbidden",
    });
  });
});
