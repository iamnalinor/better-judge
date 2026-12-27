// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from "vitest";

import { showBanner } from "../src/page/banner.ts";
import { readJudgePage } from "../src/page/judge-page.ts";

const CLIENT = "https://judge.example/cgi-bin/new-client";
const instance = { origin: "https://judge.example", entryPath: "/cgi-bin/new-client" };

const createPage = (title: string, body: string) => {
  const page = document.implementation.createHTMLDocument(title);
  page.body.innerHTML = body;
  return page;
};
const signIn = (name: string) =>
  createPage(
    `User login page [${name}]`,
    `<form method="POST"><input type="hidden" name="contest_id" value="4">
      <input name="login"><input type="password" name="password"></form>`,
  );
const signedIn = (name: string) =>
  createPage(
    `student [${name}]: Contest status`,
    `<link rel="stylesheet" href="/style/unpriv3.css"><a href="${CLIENT}?SID=0123&amp;action=137">Info</a>`,
  );

const memory = sessionStorage;
beforeEach(() => {
  memory.clear();
});

describe("judge page", () => {
  test("reads the contest from the sign-in page", () => {
    expect(readJudgePage(signIn("Graphs"), CLIENT, memory)).toEqual({
      instance,
      contestId: "4",
    });
  });

  test("maps the registration program to the participant one", () => {
    const url = "https://judge.example/cgi-bin/new-register.cgi?contest_id=4";
    expect(readJudgePage(signIn("Graphs"), url, memory)).toEqual({
      instance: { ...instance, entryPath: "/cgi-bin/new-client.cgi" },
      contestId: "4",
    });
  });

  test("remembers the contest after sign-in while its name stays the same", () => {
    readJudgePage(signIn("Graphs [2]"), CLIENT, memory);
    const url = `${CLIENT}?SID=0123&action=2`;
    expect(readJudgePage(signedIn("Graphs [2]"), url, memory)?.contestId).toBe("4");
    expect(readJudgePage(signedIn("Strings"), url, memory)).toEqual({ instance });
    expect(memory.getItem("better-judge:contest")).not.toContain("0123");
  });

  test.each([
    ["CRM field", CLIENT, createPage("CRM [Client]", '<input name="contest_id" value="4">')],
    ["one link", CLIENT, createPage("CRM", `<a href="${CLIENT}?SID=123&action=4">Info</a>`)],
    [
      "separate forms",
      CLIENT,
      createPage(
        "CRM",
        '<form method="post"><input type="hidden" name="contest_id" value="4"></form><form method="post"><input name="login"><input type="password" name="password"></form>',
      ),
    ],
    ["conflicting query", `${CLIENT}?contest_id=4&contest_id=5`, signIn("Graphs")],
    ["conflicting field", `${CLIENT}?contest_id=5`, signIn("Graphs")],
    ["invalid number", `${CLIENT}?contest_id=0`, signIn("Graphs")],
    ["another path", "https://judge.example/news", signIn("Graphs")],
    ["another program", "https://judge.example/cgi-bin/new-master", signIn("Graphs")],
    ["another site on the same path", CLIENT, createPage("New client [CRM]", "<p>Hello</p>")],
  ])("ignores %s", (_name, url, page) => {
    expect(readJudgePage(page, url, memory)).toBeUndefined();
    expect(memory).toHaveLength(0);
  });

  test("damaged memory does not break recognition", () => {
    memory.setItem("better-judge:contest", "{");
    expect(readJudgePage(signedIn("Graphs"), CLIENT, memory)).toEqual({ instance });
  });
});

describe("banner", () => {
  test("keeps its content in a closed shadow root and appears once", () => {
    const page = signIn("Graphs");
    const onOpen = vi.fn<() => void>();
    showBanner(page, memory, onOpen);
    showBanner(page, memory, onOpen);
    const banners = page.querySelectorAll("better-judge-banner");
    expect(banners).toHaveLength(1);
    expect(banners[0]?.shadowRoot).toBeNull();
    expect(page.body.textContent).not.toContain("Better Judge");
  });

  test("stays hidden after it was closed in this tab", () => {
    const page = signIn("Graphs");
    memory.setItem("better-judge:banner-closed", "1");
    showBanner(page, memory, () => undefined);
    expect(page.querySelector("better-judge-banner")).toBeNull();
  });
});
