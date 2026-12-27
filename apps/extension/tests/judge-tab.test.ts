// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { appSearch } from "../src/domain/app-address.ts";
import { pageState } from "../src/page/document-state.ts";
import {
  beginOpening,
  createReturnUrl,
  handleTabMessage,
  offerApp,
  replaceWithApp,
} from "../src/page/judge-tab.ts";
import { returnToSite } from "../src/popup/open-pages.ts";

type Listener = (message: unknown, sender: object, respond: (reply: unknown) => void) => void;
const listeners = vi.hoisted(() => new Set<Listener>());
const hasFlushed = vi.hoisted(() => vi.fn<() => Promise<boolean>>().mockResolvedValue(true));
const hasSent = vi.hoisted(() => vi.fn<(id: number, data: unknown) => Promise<boolean>>());
vi.mock("@wxt-dev/browser", () => ({
  browser: {
    tabs: { sendMessage: hasSent },
    runtime: {
      sendMessage: hasFlushed,
      getURL: () => "moz-extension://test/app.html",
      onMessage: {
        addListener: (listener: Listener) => listeners.add(listener),
        removeListener: (listener: Listener) => listeners.delete(listener),
      },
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
  const events = vi.spyOn(globalThis, "addEventListener");
  const focus = vi.spyOn(HTMLIFrameElement.prototype, "focus");
  const login = { login: "student", password: "example" };
  replaceWithApp(address, beginOpening(), login);
  // jsdom's dispatchEvent always clears isTrusted. Deliver browser events to the registered listeners.
  const identify = (nonce: string, sender: null | Window = source) => {
    const data = { type: "better-judge:identify", nonce };
    const event = { data, source: sender, origin, isTrusted: true } as MessageEvent;
    for (const [type, listener] of events.mock.calls) {
      if (type === "message" && typeof listener === "function") {
        listener(event);
      }
    }
  };
  identify("first");
  identify("foreign", foreign);
  const rejected = askForLogin("foreign");
  const first = askForLogin("first");
  globalThis.dispatchEvent(
    new MessageEvent("message", { source, origin, data: { type: "better-judge:ready" } }),
  );
  identify("foreign", foreign);
  const denied = askForLogin("foreign");
  identify("reload");
  const reload = askForLogin("reload");
  handleTabMessage({ ...message, type: "return-to-site" }, {}, vi.fn());
  expect(focus).toHaveBeenCalledOnce();
  expect(rejected).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(first).toHaveBeenCalledExactlyOnceWith(login);
  expect(reload).toHaveBeenCalledExactlyOnceWith(true);
  expect(denied).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(askForLogin("reload")).not.toHaveBeenCalled();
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
