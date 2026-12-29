import { describe, expect, test } from "vitest";

import { appSearch, parseAppAddress } from "../src/domain/app-address.ts";
import {
  hostPattern,
  parseContestId,
  parseEntryUrl,
  participantPageUrl,
} from "../src/domain/judge-address.ts";
import { parseMessage } from "../src/domain/messages.ts";
import { parsePageReport } from "../src/domain/page-report.ts";

const judge = { origin: "https://judge.example", entryPath: "/cgi-bin/new-client" };
const query = (params: Record<string, string>) => `?${new URLSearchParams(params).toString()}`;

describe("app.html parameters", () => {
  test("reads the server and the contest", () => {
    const search = query({ server: "https://judge.example/cgi-bin/new-client", contest: "17" });
    expect(parseAppAddress(search)).toEqual({
      kind: "ok",
      address: { instance: judge, contestId: "17" },
    });
  });

  test("opens contest.solutions without parameters", () => {
    expect(parseAppAddress("")).toEqual({
      kind: "ok",
      address: {
        instance: { origin: "https://contest.solutions", entryPath: "/cgi-bin/new-client" },
      },
    });
  });

  test.each([
    "javascript:alert(1)//new-client",
    "file:///new-client",
    "ftp://judge.example/new-client",
    "https://user:password@judge.example/new-client",
    "https://*/cgi-bin/new-client",
    "https://*.example.org/cgi-bin/new-client",
    "https://judge.example/new-client?SID=1",
    "https://judge.example/new-client#hash",
    "https://judge.example/new-master",
    "https://judge.example/a//new-client",
    "https://judge.example/",
    "//judge.example/new-client",
    "judge.example/new-client",
    "",
    `https://judge.example/${"a".repeat(2048)}/new-client`,
  ])("refuses the server %s", (server) => {
    expect(parseAppAddress(query({ server }))).toEqual({ kind: "invalid", parameter: "server" });
  });

  test.each(["", "0", "01", "-1", "1.5", "1e3", " 1", "1/../2", "9999999999"])(
    "refuses the contest %j",
    (contest) => {
      expect(parseContestId(contest)).toBeUndefined();
      expect(parseAppAddress(query({ contest }))).toEqual({
        kind: "invalid",
        parameter: "contest",
      });
    },
  );

  test("refuses repeated parameters", () => {
    const server = encodeURIComponent("https://judge.example/new-client");
    expect(parseAppAddress(`?server=${server}&server=${server}`).kind).toBe("invalid");
    expect(parseAppAddress("?contest=1&contest=2").kind).toBe("invalid");
  });

  test.each(["judge.example", "native.localhost"])(
    "recognizes %s but refuses embedding over HTTP",
    (host) => {
      const search = query({ server: `http://${host}/new-client` });
      expect(parseAppAddress(search).kind).toBe("ok");
      expect(parseMessage({ type: "embed", search })).toBeUndefined();
    },
  );

  test("survives a round trip", () => {
    const address = { instance: judge, contestId: "3" };
    expect(appSearch(address)).toBe("?server=https://judge.example/cgi-bin/new-client&contest=3");
    expect(parseAppAddress(appSearch(address))).toEqual({ kind: "ok", address });
  });
});

test.each([
  ["http://127.0.0.1:8080/cgi-bin/new-client", "http://127.0.0.1/*"],
  ["http://[::1]:8080/cgi-bin/new-client", "http://[::1]/*"],
  ["https://пример.рф/new-client", "https://xn--e1afmkfd.xn--p1ai/*"],
  ["https://judge.example:8443/new-client", "https://judge.example/*"],
])("a host pattern uses the canonical hostname without a port for %s", (url, pattern) => {
  const instance = parseEntryUrl(url);
  expect(instance === undefined ? "" : hostPattern(instance)).toBe(pattern);
});

describe("typed address", () => {
  const CLIENT = "https://judge.example/cgi-bin/new-client";
  test.each([
    [`${CLIENT}?contest_id=4`, `${CLIENT}?contest_id=4`],
    [" judge.example/cgi-bin/new-client ", CLIENT],
    [`${CLIENT}?SID=0123456789abcdef&action=2#top`, CLIENT],
    ["https://user:password@judge.example/cgi-bin/new-client", CLIENT],
    ["https://judge.example/cgi-bin/new-master?contest_id=4", `${CLIENT}?contest_id=4`],
    [
      "http://127.0.0.1:8080/cgi-bin/new-register.cgi",
      "http://127.0.0.1:8080/cgi-bin/new-client.cgi",
    ],
  ])("%s leads to the participant page", (raw, expected) => {
    expect(participantPageUrl(raw)).toBe(expected);
  });

  test.each([
    "",
    "judge",
    "ftp://judge.example/new-client",
    "judge.example/new-client?contest_id=1e3",
    "judge.example/new-client?contest_id=0",
    "judge.example/new-client?contest_id=01",
    "judge.example/new-client?contest_id=2&contest_id=3",
    "https://judge.example/",
    "javascript:alert(1)//new-client",
    "file:///new-client",
  ])("refuses %j", (raw) => {
    expect(participantPageUrl(raw)).toBeUndefined();
  });
});

describe("page report", () => {
  test("keeps only checked addresses", () => {
    const search = query({ server: "https://judge.example/cgi-bin/new-client", contest: "17" });
    expect(
      parsePageReport(
        { kind: "contest", token: "doc", isReplaced: true, search, name: "Graphs" },
        4,
      ),
    ).toEqual({
      kind: "contest",
      token: "doc",
      address: { instance: judge, contestId: "17" },
      isReplaced: true,
      name: "Graphs",
      tabId: 4,
    });
    expect(
      parsePageReport({ kind: "jury", url: "https://judge.example/new-client?SID=1" }, 4),
    ).toEqual({
      kind: "jury",
      address: { instance: { origin: "https://judge.example", entryPath: "/new-client" } },
      url: "https://judge.example/new-client",
    });
  });

  test.each([
    null,
    undefined,
    "?contest=1",
    { kind: "contest", token: "doc", search: "?server=evil", name: "" },
    { kind: "jury", url: "javascript:alert(1)" },
    { kind: "system" },
  ])("%j is not eJudge", (report) => {
    expect(parsePageReport(report, 4)).toEqual({ kind: "unknown" });
  });
});

describe("messages", () => {
  test("validates the address in a message", () => {
    expect(parseMessage({ type: "embed", search: "?contest=5" })).toMatchObject({
      type: "embed",
      address: { contestId: "5" },
    });
    expect(parseMessage({ type: "embed", search: "?server=evil" })).toBeUndefined();
  });

  test.each([
    null,
    "open-app",
    {},
    { type: "embed" },
    { type: "open-app" },
    { type: "other", search: "" },
  ])("ignores %j", (message) => {
    expect(parseMessage(message)).toBeUndefined();
  });
});
