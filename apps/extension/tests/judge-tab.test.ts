// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { appSearch } from "../src/domain/app-address.ts";
import { pageState } from "../src/page/document-state.ts";
import { createReturnUrl, handleTabMessage, offerApp } from "../src/page/judge-tab.ts";
import { returnToSite } from "../src/popup/open-pages.ts";

const hasFlushed = vi.hoisted(() => vi.fn<() => Promise<boolean>>().mockResolvedValue(true));
const hasSent = vi.hoisted(() => vi.fn<(id: number, data: unknown) => Promise<boolean>>());
vi.mock("@wxt-dev/browser", () => ({
  browser: {
    tabs: { sendMessage: hasSent },
    runtime: {
      sendMessage: hasFlushed,
      getURL: () => "about:blank",
      onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
    },
    storage: { local: { get: vi.fn().mockResolvedValue({}) } },
  },
}));

const address = { instance: { origin: location.origin, entryPath: "/new-client" }, contestId: "7" };
const target = { tabId: 12, address, token: pageState.token };
const message = { token: pageState.token, type: "replace", search: appSearch(address) };

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  document.body.innerHTML =
    '<form method="post"><input type="hidden" name="contest_id" value="7"><input name="login"><input type="password" name="password"></form>';
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  document.querySelector("better-judge-banner")?.remove();
});

test.each(["/new-client?contest_id=8", "/other/new-client?contest_id=7"])(
  "does not replace a different contest at %s",
  (url) => {
    history.replaceState(null, "", url);
    const respond = vi.fn<(isDone: boolean) => void>();
    handleTabMessage(message, {}, respond);
    expect(respond).toHaveBeenCalledWith(false);
    expect(document.querySelector("better-judge-app")).toBeNull();
  },
);

test("the popup closes only after the tab restores the original address and records stay", async () => {
  const close = vi.spyOn(globalThis, "close").mockImplementation(() => undefined);
  const original = "/new-client?contest_id=7#rules";
  history.replaceState(null, "", original);
  handleTabMessage(message, {}, vi.fn());
  expect(document.querySelector("better-judge-app")).not.toBeNull();
  hasSent.mockImplementation(
    async (_, data) =>
      await new Promise<boolean>((resolve) => {
        handleTabMessage(data, {}, resolve);
      }),
  );
  await returnToSite(target);
  expect(hasSent).toHaveBeenCalledWith(12, { ...message, type: "return-to-site" }, { frameId: 0 });
  expect(location.href).toBe(location.origin + original);
  expect(document.querySelector("better-judge-app")).toBeNull();
  expect(sessionStorage.getItem("better-judge:stay")).toBe("1");
  await expect(returnToSite(target)).rejects.toThrow("return-to-site");
  expect(close).toHaveBeenCalledOnce();
});

test("return follows the current contest and uses the front page after reloading the catalog", () => {
  const { instance } = address;
  history.replaceState(null, "", "/new-client?contest_id=7");
  const fromSeven = createReturnUrl(address);
  expect(fromSeven()).toBeUndefined();
  history.replaceState(null, "", "/new-client#/contests/9");
  expect(fromSeven()).toBe(`${location.origin}/new-client?contest_id=9#better-judge-return`);
  document.body.textContent = "Invalid contest";
  history.replaceState(null, "", "/new-client#/");
  expect(createReturnUrl({ instance })()).toBe(`${location.origin}/#better-judge-return`);
});

test("stale popup commands cannot open a reload or close another contest", () => {
  history.replaceState(null, "", "/new-client?contest_id=7");
  const reply = vi.fn();
  handleTabMessage({ ...message, token: "old" }, {}, reply);
  expect(reply).toHaveBeenLastCalledWith(false);
  handleTabMessage(message, {}, reply);
  history.replaceState(history.state, "", "#/contests/9");
  handleTabMessage({ ...message, type: "return-to-site" }, {}, reply);
  expect(reply).toHaveBeenLastCalledWith(false);
  expect(document.querySelector("better-judge-app")).not.toBeNull();
  history.replaceState(history.state, "", "#/contests/7");
  handleTabMessage({ ...message, type: "return-to-site" }, {}, reply);
  expect(reply).toHaveBeenLastCalledWith(true);
});

test("a late banner cannot cover the app and revocation restores the site without a banner", async () => {
  history.replaceState(null, "", "/new-client?contest_id=7");
  const pending = offerApp(address);
  const respond = vi.fn<(isDone: boolean) => void>();
  handleTabMessage(message, {}, respond);
  expect(respond).toHaveBeenCalledWith(true);
  await pending;
  expect(document.querySelector("better-judge-app")).not.toBeNull();
  expect(document.querySelector("better-judge-banner")).toBeNull();
  handleTabMessage(
    { type: "revoke", pattern: `${location.protocol}//${location.hostname}/*` },
    {},
    respond,
  );
  await Promise.resolve();
  expect(document.querySelector("better-judge-app,better-judge-banner")).toBeNull();
  expect(document.documentElement.style.visibility).toBe("");
});

test("failed startup rechecks the form and bypasses auto-open only for the recovery load", () => {
  history.replaceState(null, "", "/new-client?contest_id=7");
  const recover = createReturnUrl(address);
  document.body.textContent = "Invalid contest";
  history.replaceState(null, "", "/new-client#/contests/7");
  expect(recover(false)).toBe(`${location.origin}/new-client?contest_id=7#better-judge-recover`);
  expect(sessionStorage.getItem("better-judge:stay")).toBeNull();
});

test("a replacement form cannot be returned as the wrong contest", () => {
  history.replaceState(null, "", "/new-client#/contests/9");
  expect(createReturnUrl({ ...address, contestId: "9" })()).toBe(
    `${location.origin}/new-client?contest_id=9#better-judge-return`,
  );
});

test("manual return waits for accepted writes with a deadline", async () => {
  vi.useFakeTimers();
  try {
    vi.spyOn(globalThis, "close").mockImplementation(() => undefined);
    hasSent.mockClear().mockResolvedValue(true);
    hasFlushed.mockReturnValueOnce(new Promise(() => undefined));
    const returning = returnToSite(target);
    await vi.advanceTimersByTimeAsync(500);
    expect(hasSent).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1500);
    await returning;
    expect(hasSent).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
