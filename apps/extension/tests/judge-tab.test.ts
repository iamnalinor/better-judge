import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { appSearch } from "../src/domain/app-address.ts";
import { parsePageReport } from "../src/domain/page-report.ts";
import detect from "../src/entrypoints/detect.ts";
import { ru } from "../src/messages.ts";
import { pageState } from "../src/page/document-state.ts";
import { beginOpening, handleTabMessage, offerApp, replaceWithApp } from "../src/page/judge-tab.ts";
// @vitest-environment jsdom
import { createReturnUrl } from "../src/page/tab-address.ts";
import { returnToSite } from "../src/popup/open-pages.ts";
import { captureMessages } from "./support/trusted-messages.ts";

type Listener = (message: unknown, sender: object, respond: (reply: unknown) => void) => void;
const listeners = vi.hoisted(() => new Set<Listener>());
const sendRuntimeMessage = vi.hoisted(() =>
  vi
    .fn<(message: unknown) => Promise<unknown>>()
    .mockImplementation((message) =>
      Promise.resolve(
        message === "page-settings" ? { isAutoOpen: false, isBannerHidden: false } : true,
      ),
    ),
);
const hasSent = vi.hoisted(() => vi.fn<(id: number, data: unknown) => Promise<boolean>>());
vi.mock("@wxt-dev/browser", () => ({
  browser: {
    tabs: { sendMessage: hasSent },
    runtime: {
      sendMessage: sendRuntimeMessage,
      getURL: () => "moz-extension://test/app.html",
      onMessage: {
        addListener: (listener: Listener) => listeners.add(listener),
        removeListener: (listener: Listener) => listeners.delete(listener),
      },
    },
  },
}));

const address = { instance: { origin: location.origin, entryPath: "/new-client" }, contestId: "7" };
const target = { tabId: 12, address, token: pageState.token };
const message = { token: pageState.token, type: "replace", search: appSearch(address) };

beforeEach(() => {
  hasSent.mockClear().mockImplementation(
    async (_, data) =>
      await new Promise<boolean>((resolve) => {
        handleTabMessage(data, {}, resolve);
      }),
  );
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  document.body.innerHTML =
    '<form method="post"><input type="hidden" name="contest_id" value="7"><input name="login"><input type="password" name="password"></form>';
});
afterEach(() => {
  sendRuntimeMessage
    .mockReset()
    .mockImplementation((message) =>
      Promise.resolve(
        message === "page-settings" ? { isAutoOpen: false, isBannerHidden: false } : true,
      ),
    );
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
  await returnToSite(ru, target);
  expect(hasSent).toHaveBeenCalledWith(12, { ...message, type: "return-to-site" }, { frameId: 0 });
  expect(location.href).toBe(location.origin + original);
  expect(document.querySelector("better-judge-app")).toBeNull();
  expect(sessionStorage.getItem("better-judge:stay")).toBe("1");
  await expect(returnToSite(ru, target)).rejects.toThrow("return-to-site");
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
  pageState.writer = "reopened";
  handleTabMessage({ ...message, type: "return-to-site", writer: "old" }, {}, reply);
  expect(reply).toHaveBeenLastCalledWith(false);
  expect(document.querySelector("better-judge-app")).not.toBeNull();
  pageState.writer = undefined;
  handleTabMessage({ ...message, type: "return-to-site" }, {}, reply);
  expect(reply).toHaveBeenLastCalledWith(true);
});

const askForLogin = (nonce: string) => {
  const reply = vi.fn<(value: unknown) => void>();
  for (const listener of listeners) {
    listener({ type: "take-login", search: message.search, nonce }, {}, reply);
  }
  return reply;
};

test("only the inserted frame can renew its login handshake after ready", () => {
  history.replaceState(null, "", "/new-client?contest_id=7");
  const other = document.createElement("iframe");
  document.body.append(other);
  const foreign = other.contentWindow;
  expect(foreign).not.toBeNull();
  const source = document.defaultView;
  const origin = "moz-extension://test";
  vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockReturnValue(source);
  vi.spyOn(globalThis, "postMessage").mockImplementation(() => undefined);
  const deliver = captureMessages();
  const focus = vi.spyOn(HTMLIFrameElement.prototype, "focus");
  const login = { login: "student", password: "example" };
  replaceWithApp(address, beginOpening(), login);
  const identify = (nonce: string, sender: null | Window = source) => {
    deliver({ data: { type: "better-judge:identify", nonce }, source: sender, origin });
  };
  const ready = { source, origin, data: { type: "better-judge:ready" } };
  identify("first");
  identify("foreign", foreign);
  const rejected = askForLogin("foreign");
  // A script of the page can copy everything but the trust of the browser.
  globalThis.dispatchEvent(new MessageEvent("message", ready));
  const first = askForLogin("first");
  deliver(ready);
  identify("foreign", foreign);
  const denied = askForLogin("foreign");
  identify("reload");
  const reload = askForLogin("reload");
  const respond = vi.fn<(isDone: boolean) => void>();
  const leave = { ...message, type: "return-to-site" };
  handleTabMessage({ ...leave, writer: "first" }, {}, respond);
  expect(respond).toHaveBeenLastCalledWith(false);
  handleTabMessage({ ...leave, writer: "reload" }, {}, respond);
  expect(respond).toHaveBeenLastCalledWith(true);
  expect(focus).toHaveBeenCalledOnce();
  expect(rejected).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(first).toHaveBeenCalledExactlyOnceWith(login);
  expect(reload).toHaveBeenCalledExactlyOnceWith({
    participant: { kind: "login", value: login.login },
  });
  expect(denied).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(askForLogin("reload")).not.toHaveBeenCalled();
});

test("manual return asks the live frame after flushing and only leaves on confirmation", async () => {
  const close = vi.spyOn(globalThis, "close").mockImplementation(() => undefined);
  const hasConfirmed = vi
    .spyOn(globalThis, "confirm")
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  history.replaceState(null, "", "/new-client?contest_id=7");
  handleTabMessage(message, {}, vi.fn());
  const frame = pageState.host;
  pageState.writer = "frame";
  const current = parsePageReport(await detect.main(), target.tabId);
  if (current.kind !== "contest" || current.writer !== "frame") {
    throw new Error("Missing the writer of the detected frame");
  }
  sendRuntimeMessage.mockClear().mockResolvedValueOnce(false);
  await returnToSite(ru, current);
  expect(sendRuntimeMessage.mock.calls).toEqual([
    [{ type: "flush-app", tabId: target.tabId, writer: current.writer }],
  ]);
  expect(hasConfirmed).toHaveBeenCalledExactlyOnceWith(
    "Есть несохранённые изменения. Всё равно уйти?",
  );
  expect(hasSent).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  expect(frame?.isConnected).toBe(true);
  expect(sessionStorage.getItem("better-judge:stay")).toBeNull();
  sendRuntimeMessage.mockResolvedValueOnce(false);
  await returnToSite(ru, current);
  expect(hasConfirmed).toHaveBeenCalledTimes(2);
  expect(hasSent).toHaveBeenCalledExactlyOnceWith(
    target.tabId,
    { ...message, type: "return-to-site", writer: current.writer },
    { frameId: 0 },
  );
  expect(close).toHaveBeenCalledOnce();
  expect(frame?.isConnected).toBe(false);
  expect(pageState.writer).toBeUndefined();
  handleTabMessage(message, {}, vi.fn());
  pageState.writer = "next";
  await returnToSite(ru, { ...current, writer: "next" });
  expect(hasConfirmed).toHaveBeenCalledTimes(2);
  expect(close).toHaveBeenCalledTimes(2);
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
  sendRuntimeMessage.mockResolvedValueOnce(false);
  await new Promise<boolean>((resolve) => {
    handleTabMessage({ type: "revoke" }, {}, resolve);
  });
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
test("sign-in form with mismatched action does not transfer credentials", async () => {
  const { readSignInForm } = await import("../src/page/sign-in-form.ts");
  history.replaceState(null, "", "/new-client?contest_id=7");
  document.body.innerHTML =
    '<form method="post" action="/other/new-client"><input type="hidden" name="contest_id" value="7"><input name="login" value="alice"><input type="password" name="password" value="pw"></form>';
  expect(readSignInForm(document, address)).toBeUndefined();
  document.body.innerHTML =
    '<form method="post" action="https://evil.example/new-client"><input type="hidden" name="contest_id" value="7"><input name="login" value="alice"><input type="password" name="password" value="pw"></form>';
  expect(readSignInForm(document, address)).toBeUndefined();
  document.body.innerHTML =
    '<form method="post" action="/new-client"><input type="hidden" name="contest_id" value="7"><input name="login" value="alice"><input type="password" name="password" value="pw"></form>';
  expect(readSignInForm(document, address)).toEqual({ login: "alice", password: "pw" });
});

test("title secrets including tokens and percent-encoded SID are not saved to tab memory", async () => {
  const { readJudgePage } = await import("../src/page/judge-page.ts");
  history.replaceState(null, "", "/new-client?contest_id=7");
  for (const title of [
    "u [token=marker]: main",
    "u [access_token=marker]: main",
    "u [S%49D=marker]: main",
  ]) {
    sessionStorage.clear();
    document.title = title;
    const page = readJudgePage(document, location.href, sessionStorage);
    expect(page?.name).toBe("");
    expect(sessionStorage.getItem("better-judge:contest")).toBeNull();
  }
});

test("a stale pageshow check-page-access response cannot revoke a revived script", async () => {
  const { watchBanner } = await import("../src/page/judge-tab.ts");
  history.replaceState(null, "", "/new-client?contest_id=7");
  watchBanner();
  const staleCheck = Promise.withResolvers<boolean>();
  sendRuntimeMessage.mockReturnValueOnce(staleCheck.promise);
  globalThis.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  sendRuntimeMessage.mockResolvedValueOnce(false);
  handleTabMessage({ type: "revoke" }, {}, vi.fn());
  await Promise.resolve();
  watchBanner();
  await offerApp(address);
  expect(document.querySelector("better-judge-banner")).not.toBeNull();
  staleCheck.resolve(false);
  await Promise.resolve();
  await Promise.resolve();
  expect(document.querySelector("better-judge-banner")).not.toBeNull();
});

test("re-sending the same requestId after manual return is ignored as already delivered", () => {
  history.replaceState(null, "", "/new-client?contest_id=7");
  const reply = vi.fn<(isDone: boolean) => void>();
  const req = { ...message, requestId: "req-once", expiresAt: Date.now() + 60_000 };
  handleTabMessage(req, {}, reply);
  expect(reply).toHaveBeenLastCalledWith(true);
  expect(document.querySelector("better-judge-app")).not.toBeNull();
  handleTabMessage({ ...message, type: "return-to-site" }, {}, reply);
  expect(document.querySelector("better-judge-app")).toBeNull();
  handleTabMessage(req, {}, reply);
  expect(reply).toHaveBeenLastCalledWith(true);
  expect(document.querySelector("better-judge-app")).toBeNull();
});

test("live interface-language translates the banner and bfcache restore prefers fresher settings", async () => {
  const { watchBanner } = await import("../src/page/judge-tab.ts");
  history.replaceState(null, "", "/new-client?contest_id=7");
  watchBanner();
  sendRuntimeMessage.mockImplementation((request) =>
    Promise.resolve(
      request === "page-settings"
        ? { isAutoOpen: false, isBannerHidden: false, locale: "ru" }
        : true,
    ),
  );
  await offerApp(address);
  expect(document.querySelector<HTMLElement>("better-judge-banner")?.lang).toBe("ru");

  const reply = vi.fn<(isDone: boolean) => void>();
  handleTabMessage({ type: "interface-language", locale: "en" }, {}, reply);
  expect(reply).toHaveBeenCalledWith(true);
  expect(document.querySelector<HTMLElement>("better-judge-banner")?.lang).toBe("en");

  // Simulate language changing while the tab was in bfcache and missed the broadcast.
  sendRuntimeMessage.mockImplementation((request) =>
    Promise.resolve(
      request === "page-settings"
        ? { isAutoOpen: false, isBannerHidden: false, locale: "ru" }
        : true,
    ),
  );
  globalThis.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  await vi.waitFor(() => {
    expect(document.querySelector<HTMLElement>("better-judge-banner")?.lang).toBe("ru");
  });
});
