// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { capabilitiesOf, type HttpResponse, type Transport } from "@better-judge/contract";

import { createEjudgeProvider } from "../src/index.ts";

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
const clarsPage = (rows: string) => `<table class="table">
<tr><th class="b1">Clar ID</th><th class="b1">Flags</th><th class="b1">Time</th><th class="b1">Size</th>
<th class="b1">From</th><th class="b1">To</th><th class="b1">Subject</th><th class="b1">View</th></tr>${rows}</table>
<p><a href="${instance.origin}${instance.entryPath}?SID=${SID}&amp;action=142&amp;all_clars=1">View all</a></p>`;
const clarPage = `<h2>Message #9</h2>
<table class="table-14">
<tr><td>Number:</td><td>9</td></tr>
<tr><td>Time:</td><td>0:00:10</td></tr>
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
function standWith(pages: { standings: string; clars: string; clar: string }, names?: string[]) {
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
      return jsonReply({ ok: true, result: status });
    }
    if (action === "problem-status-json") {
      return jsonReply(problemStatus);
    }
    if (action === "logout") {
      return jsonReply({ ok: true });
    }

    const pageByAction: Record<string, string> = {
      standings: pages.standings,
      "view-clar": pages.clar,
      "view-clars": pages.clars,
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
  it("probes both pages with the session cookie instead of json parameters", async () => {
    const { judge, send } = standWith({
      standings: standingsPage,
      clars: clarsPage(clarRow),
      clar: clarPage,
    });
    const session = await judge.login(ref, credentials);
    const probe = send.mock.calls.find(
      ([request]) =>
        request.body instanceof URLSearchParams && request.body.get("action") === "standings",
    )?.[0];
    expect(probe?.body?.get("json")).toBeNull();
    expect(probe?.body?.get("SID")).toBe(SID);
    expect(probe?.body?.get("EJSID")).toBeNull();
    expect(probe?.headers?.["Cookie"]).toBe(`EJSID=${EJSID}`);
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

  it("caches standings availability per participant, never across users", async () => {
    // The queue hands out alice, alice, bob for the three logins below.
    const { judge, send } = standWith({ standings: standingsPage, clars: "", clar: "" }, [
      "alice",
      "alice",
      "bob",
    ]);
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
