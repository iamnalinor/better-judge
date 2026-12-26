// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from "vitest";

import { originalPageUrl } from "../src/domain/original-page.ts";
import { isFormStarted, keepReturn, readAutoOpenPage } from "../src/page/auto-open.ts";

const instance = { origin: "https://judge.example", entryPath: "/cgi-bin/new-client" };
const CLIENT = `${instance.origin}${instance.entryPath}`;
const SIGN_IN = `${CLIENT}?contest_id=4`;
const memory = sessionStorage;

const createPage = (body: string) => {
  const page = document.implementation.createHTMLDocument("User login page [Graphs]");
  page.body.innerHTML = body;
  return page;
};
const signIn = () =>
  createPage(
    '<form><input type="hidden" name="contest_id" value="4"><input type="text" name="login"><input type="password"></form>',
  );
const signedIn = () => createPage(`<a href="${CLIENT}?SID=0123&amp;action=2">Info</a>`);

beforeEach(() => {
  memory.clear();
});

test("opens a sign-in page that the user has come to or reloaded", () => {
  const address = { instance, contestId: "4" };
  expect(readAutoOpenPage(signIn(), { href: SIGN_IN, navigation: "navigate" }, memory)).toEqual(
    address,
  );
  expect(readAutoOpenPage(signIn(), { href: SIGN_IN, navigation: "reload" }, memory)).toEqual(
    address,
  );
});

test.each([
  ["the answer to a sign-in form", CLIENT, signIn()],
  ["the registration program", `${instance.origin}/cgi-bin/new-register?contest_id=4`, signIn()],
  ["a page without a form", SIGN_IN, createPage('<input type="hidden" name="contest_id">')],
  ["a course page", `${instance.origin}/hse/26/?contest_id=4`, signIn()],
])("leaves %s alone", (_name, url, page) => {
  expect(readAutoOpenPage(page, { href: url, navigation: "navigate" }, memory)).toBeUndefined();
});

test("stays on the site after «Back», even when the page is reloaded", () => {
  expect(
    readAutoOpenPage(signIn(), { href: SIGN_IN, navigation: "back_forward" }, memory),
  ).toBeUndefined();
  expect(
    readAutoOpenPage(signIn(), { href: SIGN_IN, navigation: "reload" }, memory),
  ).toBeUndefined();
});

test("stays on the site after the user has signed in and out there", () => {
  readAutoOpenPage(
    signedIn(),
    { href: `${CLIENT}?SID=0123&action=2`, navigation: "navigate" },
    memory,
  );
  expect(
    readAutoOpenPage(signIn(), { href: SIGN_IN, navigation: "navigate" }, memory),
  ).toBeUndefined();
  expect(JSON.stringify(Object.entries(memory))).not.toContain("0123");
});

test("stays on the site after the link in Better Judge and cleans the address", () => {
  const url = new URL(originalPageUrl({ instance, contestId: "4" }));
  const replaceState = vi.fn<History["replaceState"]>();
  keepReturn(url, { replaceState, state: null }, memory);
  expect(replaceState).toHaveBeenCalledWith(null, "", "/cgi-bin/new-client?contest_id=4");
  expect(
    readAutoOpenPage(signIn(), { href: SIGN_IN, navigation: "reload" }, memory),
  ).toBeUndefined();
});

test("an unknown contest leads to the front page of the site", () => {
  expect(originalPageUrl({ instance })).toBe("https://judge.example/#better-judge-return");
});

test("tells typing from fields filled in by the browser", () => {
  const page = signIn();
  expect(isFormStarted(page, true)).toBe(false);
  page.querySelector<HTMLInputElement>('input[name="login"]')?.setAttribute("value", "saved");
  expect(isFormStarted(page, true)).toBe(false);
  for (const field of page.querySelectorAll<HTMLInputElement>('input[type="password"]')) {
    field.value = "x";
  }
  expect(isFormStarted(page, false)).toBe(false);
  expect(isFormStarted(page, true)).toBe(true);
});
