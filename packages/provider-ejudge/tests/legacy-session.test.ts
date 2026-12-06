// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { capabilitiesOf, type HttpResponse, type Transport } from "@better-judge/contract";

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
const actionOf = (request: Parameters<Transport["send"]>[0]): string =>
  (request.body instanceof URLSearchParams ? request.body.get("action") : null) ?? "";
const htmlPage = (markup: string): HttpResponse =>
  replyOf(`<html><body>${markup}</body></html>`, "text/html");

/** Replies for a stand that serves the given legacy pages to one seeded participant. */
function standWith(
  pages: { standings: string; clars: string; clar: string },
  options: {
    names?: string[];
    contest?: typeof status.contest & {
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

  const route = (request: Parameters<Transport["send"]>[0]): HttpResponse => {
    const action = actionOf(request);
    if (action === "login-json") {
      return nextLogin();
    }
    if (action === "contest-status-json") {
      return jsonReply({ ok: true, result: { ...status, contest } });
    }
    if (action === "problem-status-json") {
      return jsonReply(problemStatus);
    }
    if (action === "logout") {
      return jsonReply({ ok: true });
    }

    const pageByAction: Record<string, string> = {
      standings: pages.standings === "" ? disabledStandings : pages.standings,
      "view-clar": pages.clar,
      "view-clars": pages.clars === "" ? disabledClars : pages.clars,
    };
    return htmlPage(pageByAction[action] ?? "");
  };
  const send = vi.fn<Transport["send"]>(
    // eslint-disable-next-line @typescript-eslint/require-await -- The stand computes replies synchronously; only HttpResponse reads are async.
    async (request) => route(request),
  );
  const judge = createEjudgeProvider({ transport: { kind: "fetch", send } });
  return { judge, send };
}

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
      expect(request.body?.get("json")).toBe("1");
      expect(request.body?.get("SID")).toBe(SID);
      expect(request.body?.get("EJSID")).toBe(EJSID);
      expect(request.headers?.["Cookie"]).toBeUndefined();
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
    "rejects an unexpected successful %s probe",
    async (page) => {
      const { judge } = standWith({
        standings: "",
        clars: "",
        clar: "",
        [page]: "<main>Under maintenance</main>",
      });
      await expect(judge.login(ref, credentials)).rejects.toMatchObject({ kind: "protocol" });
    },
  );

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
      expect((await judge.login(ref, credentials)).standings).toBeUndefined();
      contest.is_started = true;
      pages.standings = standingsPage;
      expect((await judge.login(ref, credentials)).standings).toBeDefined();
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
    await expect(judge.login(ref, credentials)).rejects.toMatchObject({ kind: "protocol" });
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
    await expect(judge.login(ref, credentials)).rejects.toMatchObject({ kind: "protocol" });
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
    const summary = { id: "9", subject: "A: Hi", serverTime: { text, label: "Время сервера" } };
    await expect(session.clars?.list()).resolves.toEqual([summary]);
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
    expect(await feature.list()).toEqual([
      { id: "9", subject: "A: Hi", sentAt: startedAtMs + 10_000 },
    ]);
    expect(await feature.read("9")).toMatchObject({ id: "9", subject: "A: Hi" });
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
    await expect(session.clars?.list()).resolves.toEqual([]);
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
    await expect(session.standings?.load()).rejects.toMatchObject({ kind: "protocol" });
    expect((await judge.login(ref, credentials)).standings).toBeUndefined();
  });

  it("reprobes after unexpected markup and never caches it as unavailability", async () => {
    const pages = { standings: standingsPage, clars: "", clar: "" };
    const { judge } = standWith(pages);
    const session = await judge.login(ref, credentials);
    pages.standings = "<main>Under maintenance</main>";
    await expect(session.standings?.load()).rejects.toMatchObject({ kind: "protocol" });
    await expect(judge.login(ref, credentials)).rejects.toMatchObject({ kind: "protocol" });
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
      "view-problem-submit",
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
