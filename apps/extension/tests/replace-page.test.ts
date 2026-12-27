// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { showBanner } from "../src/page/banner.ts";
import { coverPage, uncoverPage } from "../src/page/page-cover.ts";
import { replacePage } from "../src/page/replace-page.ts";
import { APP_STATE } from "../src/page/view.ts";

const original = "/cgi-bin/new-client?SID=test-session#rules";
const state = { site: 1 };
const style = document.documentElement.style;
const route = (isNew: boolean) => ({ type: "better-judge:route", isNew, route: "#/contests/7" });
const ready = { type: "better-judge:ready" };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  sessionStorage.clear();
  history.replaceState(state, "", original);
  document.title = "Graphs";
  style.cssText = "visibility:visible!important;overflow-x:scroll!important;overflow-y:auto";
});

afterEach(() => {
  uncoverPage();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const open = (delay = 0) => {
  const cover = coverPage();
  vi.advanceTimersByTime(delay);
  const onReturn = vi.fn<() => void>();
  const source = document.defaultView;
  vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockReturnValue(source);
  const leave = replacePage({ cover, src: "about:blank", getReturnUrl: () => undefined, onReturn });
  const send = (data: unknown): void => {
    globalThis.dispatchEvent(
      new MessageEvent("message", { source, data, origin: location.origin }),
    );
  };
  return { leave, send, onReturn, cover };
};

const expectOriginal = () => {
  expect(document.querySelector("better-judge-app")).toBeNull();
  expect(document.title).toBe("Graphs");
  expect(location.href.endsWith(original)).toBe(true);
  expect(history.state).toEqual(state);
  expect(style.visibility).toBe("visible");
  expect(style.overflowX).toBe("scroll");
  expect(style.getPropertyPriority("overflow-x")).toBe("important");
  expect(style.overflowY).toBe("auto");
};

test("opening the catalog removes the site query even before the first router write", () => {
  const { send, leave } = open();
  expect(location.search).toBe("");
  send(ready);
  expect(location.search).toBe("");
  leave();
  expectOriginal();
});

test("the deadline includes time before parsing and ignores late ready and return", () => {
  const { leave, send, onReturn } = open(9900);
  expect(style.visibility).toBe("hidden");
  vi.advanceTimersByTime(100);
  expectOriginal();
  send(ready);
  send(route(true));
  leave();
  expectOriginal();
  expect(onReturn).toHaveBeenCalledOnce();
  expect(sessionStorage).toHaveLength(0);
});

test("an explicit failure restores the form immediately without setting stay", () => {
  const { send } = open();
  send(route(false));
  send({ type: "better-judge:failed" });
  expectOriginal();
  expect(sessionStorage).toHaveLength(0);
});

test("replace, push and forward keep SID out of app addresses and restore the site", () => {
  const { leave, send } = open();
  send(ready);
  vi.advanceTimersByTime(11_000);
  expect(style.visibility).toBe("hidden");
  for (const isNew of [false, true]) {
    send(route(isNew));
    expect(location.search).toBe("");
    expect(history.state).toBe(APP_STATE);
  }
  send({ type: "better-judge:look", title: "App", icon: "data:," });
  expect(document.title).toBe("App");
  leave();
  expectOriginal();
  expect(sessionStorage.getItem("better-judge:stay")).toBe("1");
  history.replaceState(APP_STATE, "", "/cgi-bin/new-client#/contests/8");
  globalThis.dispatchEvent(new PopStateEvent("popstate"));
  expectOriginal();
});

test("hashchange and popstate forward the same route only once", () => {
  const { send, leave } = open();
  const post = vi.spyOn(globalThis, "postMessage").mockImplementation(() => undefined);
  send(ready);
  history.replaceState(null, "", "/cgi-bin/new-client#/contests/9");
  globalThis.dispatchEvent(new HashChangeEvent("hashchange"));
  globalThis.dispatchEvent(new PopStateEvent("popstate"));
  expect(post).toHaveBeenCalledOnce();
  expect(history.state).toBe(APP_STATE);
  leave();
  expectOriginal();
  history.replaceState(null, "", "/new-client#/site");
  globalThis.dispatchEvent(new PopStateEvent("popstate"));
  expect(location.hash).toBe("#/site");
  expect(location.search).toBe("");
});

test("a new extension context can undo the old cover", () => {
  const { send, cover } = open();
  send({ type: "better-judge:look", title: "App", icon: "data:," });
  uncoverPage();
  expect(document.title).toBe("Graphs");
  expect(style.visibility).toBe("visible");
  expect(document.querySelector("better-judge-app")).toBeNull();
  // Only the original context can restore the private URL, never the replacement script.
  expect(location.search).toBe("");
  cover.restore();
  expectOriginal();
});

test("only automatic cross-document navigation is cancelled under the app", () => {
  const navigation = new EventTarget();
  vi.stubGlobal("navigation", navigation);
  const { leave } = open();
  const isAccepted = (isUserInitiated: boolean, isSameDocument: boolean) =>
    navigation.dispatchEvent(
      Object.assign(new Event("navigate", { cancelable: true }), {
        userInitiated: isUserInitiated,
        destination: { sameDocument: isSameDocument },
        navigationType: "replace",
      }),
    );
  expect(isAccepted(false, false)).toBe(false);
  expect(isAccepted(true, false)).toBe(true);
  expect(isAccepted(false, true)).toBe(true);
  leave();
  expect(isAccepted(false, false)).toBe(true);
});

test("removed banners no longer measure the form on resize", async () => {
  document.body.innerHTML = '<form><input type="password"></form>';
  const measure = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
  showBanner(document, sessionStorage, () => undefined);
  showBanner(document, sessionStorage, () => undefined);
  document.querySelector("better-judge-banner")?.remove();
  await Promise.resolve();
  measure.mockClear();
  globalThis.dispatchEvent(new Event("resize"));
  expect(measure).not.toHaveBeenCalled();
});

test("banner buttons highlight a mouse and keyboard focus, but not a touch", () => {
  const attach = vi.spyOn(Element.prototype, "attachShadow");
  const banner = showBanner(document, sessionStorage, vi.fn());
  const root: unknown = attach.mock.results[0]?.value;
  expect(root).toBeInstanceOf(ShadowRoot);
  if (!(root instanceof ShadowRoot)) {
    throw new TypeError("Missing banner shadow root");
  }
  const buttons = root.querySelectorAll("button");
  expect(buttons).toHaveLength(2);
  for (const button of buttons) {
    button.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "touch" }));
    expect(button.style.backgroundColor).toBe("transparent");
    button.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" }));
    expect(button.style.backgroundColor).not.toBe("transparent");
    button.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" }));
    expect(button.style.backgroundColor).toBe("transparent");
    button.focus();
    expect(button.style.outline).toContain("2px solid");
    button.blur();
    expect(button.style.outline).toBe("");
  }
  banner?.remove();
});
