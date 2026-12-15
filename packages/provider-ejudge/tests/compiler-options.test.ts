// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { languageId, type Transport } from "@better-judge/contract";

import { createEjudgeProvider } from "../src/index.ts";
import { disabledClars, disabledStandings } from "./legacy-fixtures.ts";

const SID = "01aa55aa77aa99aa";
const EJSID = "02bb55bb77bb99bb";
const ref = {
  instance: { origin: "https://judge.invalid", entryPath: "/cgi-bin/new-client" },
  contestId: "1",
};
const status = {
  contest: { id: 1 },
  compilers: [
    { id: 2, short_name: "gcc", long_name: "GNU C 4.4.3" },
    { id: 3, short_name: "python3", long_name: "Python 3" },
  ],
};
const payloads = {
  "login-json": {
    SID,
    EJSID,
    user_id: 1,
    user_login: "student",
    user_name: "Student Name",
    contest_id: 1,
  },
  "contest-status-json": status,
};

async function fixture(page: string, pageStatus = 200) {
  const send = vi.fn<Transport["send"]>();
  send.mockResolvedValueOnce(Response.json({ ok: true, result: payloads["login-json"] }));
  send.mockResolvedValueOnce(Response.json({ ok: true, result: payloads["contest-status-json"] }));
  send.mockResolvedValueOnce(new Response(""));
  // Session construction probes the standings and clarification pages; this stand has neither,
  // so only the participant info page returns the fixture below.
  send.mockImplementation(
    // eslint-disable-next-line @typescript-eslint/require-await -- The stand computes replies synchronously.
    async (request) => {
      const action = request.body instanceof URLSearchParams ? request.body.get("action") : null;
      const isInfo = action === "main-page";
      const markup = action === "standings" ? disabledStandings : disabledClars;
      return new Response(isInfo ? page : markup, {
        status: isInfo ? pageStatus : 200,
      });
    },
  );
  const transport: Transport = { kind: "fetch", send };
  const session = await createEjudgeProvider({ transport }).login(ref, {
    login: "student",
    password: "example",
  });
  const feature = session.compilerOptions;
  if (feature === undefined) {
    throw new Error("Missing compiler options feature");
  }
  return { send, feature };
}

describe("published participant compiler options", () => {
  it("reads only on demand and matches known languages without losing empty options", async () => {
    const { send, feature } = await fixture(
      `<div id="HideOptions"><table>
        <tr><th>Language</th><th>Name</th><th>Options</th></tr>
        <tr><td>gcc</td><td>GNU C</td><td> -std=gnu99 &amp; -lm </td></tr>
        <tr><td>gcc</td><td>Duplicate</td><td>-O3</td></tr>
        <tr><td>python3</td><td>Python</td><td></td></tr>
        <tr><td>unknown</td><td>Other</td><td>-O1</td></tr>
      </table></div>`,
    );
    expect(send.mock.calls.map(([request]) => request.body?.get("action"))).toEqual([
      "login-json",
      "contest-status-json",
      "main-page",
      "standings",
      "view-clars",
    ]);
    await expect(feature.load()).resolves.toEqual([
      { languageId: languageId("2"), text: " -std=gnu99 & -lm " },
      { languageId: languageId("3"), text: "" },
    ]);
    const request = send.mock.lastCall?.[0];
    expect(request?.body?.get("action")).toBe("main-page");
    expect(request?.body?.get("SID")).toBe(SID);
    expect(request?.body?.get("EJSID")).toBe(EJSID);
  });

  it("returns no rows on an info page without the compiler table", async () => {
    const { feature } = await fixture("<main><table><tr><td>gcc</td></tr></table></main>");
    await expect(feature.load()).resolves.toEqual([]);
  });

  it.each([403, 503])("explains mandatory password changes on HTTP %i", async (status) => {
    const { feature } = await fixture(
      `<form method="post">
        <input name="oldpasswd" type="password">
        <input name="newpasswd1" type="password">
        <input name="newpasswd2" type="password">
      </form>`,
      status,
    );
    await expect(feature.load()).rejects.toMatchObject({
      kind: "forbidden",
      userMessage: "Смените пароль на сайте eJudge, затем вернитесь в Better Judge.",
    });
  });

  it.each([
    [403, "forbidden"],
    [503, "protocol"],
  ])("keeps the HTTP %i error for an unrelated page with a form", async (status, kind) => {
    const { feature } = await fixture(
      '<form><input type="password" name="password"></form>',
      status,
    );
    await expect(feature.load()).rejects.toThrow(`${kind} (HTTP ${status})`);
  });

  it.each([
    "<title>Contest: Error: Invalid session</title>",
    "<form><input type=password></form>",
    '{"ok":false,"error":{"symbol":"ERR_INV_SESSION"}}',
  ])("recognizes an expired participant session", async (page) => {
    const { feature } = await fixture(page);
    await expect(feature.load()).rejects.toMatchObject({ kind: "sessionExpired" });
  });
});
