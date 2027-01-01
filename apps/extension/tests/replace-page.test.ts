// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { showBanner } from "../src/page/banner.ts";
import { coverPage, uncoverPage } from "../src/page/page-cover.ts";
import { replacePage } from "../src/page/replace-page.ts";
import { APP_STATE, chooseView } from "../src/page/view.ts";
import { captureMessages } from "./support/trusted-messages.ts";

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
  if (delay > 0) {
    vi.advanceTimersByTime(delay);
  }
  const onReturn = vi.fn<() => void>();
  const source = document.defaultView;
  vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockReturnValue(source);
  const deliver = captureMessages();
  const leave = replacePage({
    cover,
    src: `${location.origin}/app.html`,
    getReturnUrl: () => undefined,
    onReturn,
  });
  const send = (data: unknown): void => {
    deliver({ source, data, origin: location.origin });
  };
  return { leave, send, onReturn, cover, deliver };
};

const expectOriginal = () => {
  expect(document.querySelector("better-judge-app")).toBeNull();
  expect(document.title).toBe("Graphs");
  expect(location.href.includes("test-session")).toBe(false);

  expect(style.visibility).toBe("visible");
  expect(style.overflowX).toBe("scroll");
  expect(style.getPropertyPriority("overflow-x")).toBe("important");
  expect(style.overflowY).toBe("auto");
};

test.each([
  [true, "rgb(20, 20, 20)"],
  [false, "rgb(250, 250, 248)"],
] as const)("the cover follows system dark mode (%s) before the frame mounts", (matches, color) => {
  vi.stubGlobal("matchMedia", () => ({ matches }));
  style.setProperty("background-color", "navy", "important");
  const cover = coverPage();
  expect(style.backgroundColor).toBe(color);
  cover.restore();
  expect(style.backgroundColor).toBe("navy");
  expect(style.getPropertyPriority("background-color")).toBe("important");
});

test("restoring the page preserves a background changed by the site", () => {
  const cover = coverPage();
  style.setProperty("background-color", "red", "important");
  cover.restore();
  expect(style.backgroundColor).toBe("red");
});

test("opening the catalog removes the site query even before the first router write", () => {
  const { send, leave } = open();
  expect(location.search).toBe("");
  send(ready);
  expect(location.search).toBe("");
  leave();
  expectOriginal();
});

test.each(["", ".cgi"])(
  "registration uses the participant path for reload and sharing (%s)",
  (suffix) => {
    const registration = `/cgi-bin/new-register${suffix}`;
    history.replaceState(null, "", `${registration}?contest_id=7`);
    const { send, leave } = open();
    send(ready);
    send(route(false));
    const { href } = location;
    expect(href).toBe(`${location.origin}/cgi-bin/new-client${suffix}#/contests/7`);
    expect(chooseView({ history, href, memory: sessionStorage })).toBe("app");
    expect(chooseView({ history: { state: null }, href, memory: sessionStorage })).toBe("sign-in");
    leave();
    expect(location.pathname).toBe(registration);
  },
);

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
    expect(history.state).toMatchObject({ app: APP_STATE });
  }
  send({ type: "better-judge:look", title: "App", icon: "data:," });
  expect(document.title).toBe("App");
  leave();
  expectOriginal();
  expect(sessionStorage.getItem("better-judge:stay")).toBe("1");
  history.replaceState(APP_STATE, "", "/cgi-bin/new-client#/contests/8");
  globalThis.dispatchEvent(new PopStateEvent("popstate"));
  expect(location.hash).toBe("#/contests/8");
});

test("hashchange and popstate forward the same route only once", () => {
  const { send, leave } = open();
  const post = vi.spyOn(globalThis, "postMessage").mockImplementation(() => undefined);
  send(ready);
  history.replaceState(null, "", "/cgi-bin/new-client#/contests/9");
  globalThis.dispatchEvent(new HashChangeEvent("hashchange"));
  globalThis.dispatchEvent(new PopStateEvent("popstate"));
  expect(post).toHaveBeenCalledOnce();
  expect(history.state).toMatchObject({ app: APP_STATE });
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
  const schedule = vi.spyOn(globalThis, "requestAnimationFrame");
  const cancel = vi.spyOn(globalThis, "cancelAnimationFrame");
  const on = vi.spyOn(globalThis, "addEventListener");
  const off = vi.spyOn(globalThis, "removeEventListener");
  showBanner(document, sessionStorage, { onOpen: () => undefined, locale: "ru" });
  showBanner(document, sessionStorage, { onOpen: () => undefined, locale: "ru" });
  globalThis.dispatchEvent(new Event("resize"));
  const frame: unknown = schedule.mock.results.at(-1)?.value;
  expect(frame).toBeDefined();
  document.querySelector("better-judge-banner")?.remove();
  await Promise.resolve();
  expect(cancel).toHaveBeenCalledWith(frame);
  const resize = on.mock.calls.findLast(([type]) => type === "resize")?.[1];
  expect(resize).toBeTypeOf("function");
  expect(off).toHaveBeenCalledWith("resize", resize);
  schedule.mockClear();
  globalThis.dispatchEvent(new Event("resize"));
  vi.advanceTimersByTime(20);
  expect(schedule).not.toHaveBeenCalled();
});

test("banner buttons highlight a mouse and keyboard focus, but not a touch", () => {
  const attach = vi.spyOn(Element.prototype, "attachShadow");
  const banner = showBanner(document, sessionStorage, { onOpen: vi.fn(), locale: "ru" });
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
    expect(button.style.outline).toMatch(/2px solid (#fff|rgb\(255, 255, 255\))/u);
    button.blur();
    expect(button.style.outline).toBe("");
  }
  banner?.remove();
});

test("return never copies a session through Back, Forward or a second opening", async () => {
  vi.useRealTimers();
  const { leave, send } = open();
  send(ready);
  send(route(false));
  send(route(true));
  send(route(true));
  leave();
  const move = async (direction: "back" | "forward") => {
    const moved = new Promise<void>((resolve) => {
      globalThis.addEventListener(
        "popstate",
        () => {
          resolve();
        },
        { once: true },
      );
    });
    history[direction]();
    await moved;
    expect(location.href.includes("test-session")).toBe(false);
  };
  expect(location.href.includes("test-session")).toBe(false);
  await move("back");
  await move("back");
  expect(history.state).toEqual(state);
  await move("forward");
  await move("forward");
  const next = open();
  next.leave();
  await move("back");
});

test.each(["#rules", "#/contests/7"])(
  "Back to an unowned entry %s uncovers without rewriting it once everything is saved",
  (hash) => {
    const { send } = open();
    send(ready);
    history.replaceState(null, "", `/new-client?contest_id=9${hash}`);
    globalThis.dispatchEvent(new PopStateEvent("popstate"));
    expect(style.visibility).toBe("hidden");
    send({ type: "better-judge:leave", isSaved: true });
    expect(style.visibility).toBe("visible");
    expect(location.hash).toBe(hash);
    expect(location.search).toBe("?contest_id=9");
  },
);

test("Back with text that is not saved returns to the app", () => {
  const { send, leave, onReturn } = open();
  const forward = vi.spyOn(history, "forward").mockImplementation(() => undefined);
  send(ready);
  const owned: unknown = history.state;
  const { href } = location;
  history.replaceState(null, "", "/new-client?contest_id=9");
  globalThis.dispatchEvent(new PopStateEvent("popstate"));
  send({ type: "better-judge:leave", isSaved: false });
  expect(forward).toHaveBeenCalledOnce();
  history.replaceState(owned, "", href);
  globalThis.dispatchEvent(new PopStateEvent("popstate"));
  vi.advanceTimersByTime(10_000);
  expect(onReturn).not.toHaveBeenCalled();
  expect(style.visibility).toBe("hidden");
  leave();
});

test("Back keeps a live frame open when it does not answer in time, and exits if the frame is gone", () => {
  const { send, onReturn, leave } = open();
  const forward = vi.spyOn(history, "forward").mockImplementation(() => undefined);
  send(ready);
  history.replaceState(null, "", "/new-client?contest_id=9");
  globalThis.dispatchEvent(new PopStateEvent("popstate"));
  vi.advanceTimersByTime(1000);
  expect(onReturn).not.toHaveBeenCalled();
  expect(forward).toHaveBeenCalledOnce();
  leave();

  const second = open();
  second.send(ready);
  vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockReturnValue(null);
  history.replaceState(null, "", "/new-client?contest_id=9");
  globalThis.dispatchEvent(new PopStateEvent("popstate"));
  vi.advanceTimersByTime(1000);
  expect(second.onReturn).toHaveBeenCalledOnce();
});

test("navigation during startup wins over the first router write", () => {
  const { send, leave } = open();
  const post = vi.spyOn(globalThis, "postMessage").mockImplementation(() => undefined);
  history.replaceState(history.state, "", "#/contests/9");
  globalThis.dispatchEvent(new PopStateEvent("popstate"));
  send(route(false));
  send(ready);
  expect(post).toHaveBeenCalledWith(
    { type: "better-judge:go", route: "#/contests/9" },
    expect.any(String),
  );
  leave();
});

test("removing the actual host after ready restores the site once", async () => {
  const { send, leave, onReturn } = open();
  send(ready);
  document
    .querySelector("better-judge-app")
    ?.replaceWith(document.createElement("better-judge-app"));
  await Promise.resolve();
  expect(style.visibility).toBe("visible");
  leave();
  expect(onReturn).toHaveBeenCalledOnce();
});

test("another origin or an event made by the page cannot cancel the deadline", () => {
  const { deliver } = open();
  const source = document.defaultView;
  deliver({ source, data: ready, origin: "https://another.test" });
  globalThis.dispatchEvent(
    new MessageEvent("message", { source, data: ready, origin: location.origin }),
  );
  vi.advanceTimersByTime(10_000);
  expect(style.visibility).toBe("visible");
});

test("an unknown hash edit keeps the live screen and its way back", () => {
  const { send, leave, onReturn } = open();
  send(ready);
  send(route(false));
  history.replaceState(null, "", "#/missing");
  globalThis.dispatchEvent(new HashChangeEvent("hashchange"));
  expect(onReturn).not.toHaveBeenCalled();
  expect(location.hash).toBe("#/contests/7");
  leave();
  expect(onReturn).toHaveBeenCalledOnce();
});

test("a reloaded iframe arms a fresh startup deadline and restores if it hangs", () => {
  const cover = coverPage();
  const onReturn = vi.fn<() => void>();
  const source = document.defaultView;
  const origin = "moz-extension://test";
  vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockReturnValue(source);
  const deliver = captureMessages();
  replacePage({
    cover,
    src: `${origin}/app.html`,
    getReturnUrl: () => undefined,
    onReturn,
  });
  deliver({ source, data: ready, origin });
  vi.advanceTimersByTime(15_000);
  expect(style.visibility).toBe("hidden");
  deliver({ source, data: { type: "better-judge:identify", nonce: "reload" }, origin });
  vi.advanceTimersByTime(10_000);
  expectOriginal();
  expect(onReturn).toHaveBeenCalledOnce();
});

test("Back after returning navigates when a history entry belongs to another contest", () => {
  history.replaceState(state, "", "/cgi-bin/new-client?contest_id=7");
  const { send, leave } = open();
  send(ready);
  send({ type: "better-judge:route", isNew: true, route: "#/contests/9" });
  send({ type: "better-judge:route", isNew: true, route: "#/contests/7" });
  const entry9 = { ...(history.state as Record<string, unknown>), initial: false };
  leave();
  const replace = vi.fn();
  vi.stubGlobal(
    "location",
    Object.assign(new URL(`${location.origin}/cgi-bin/new-client#/contests/9`), { replace }),
  );
  history.replaceState(entry9, "", "/cgi-bin/new-client#/contests/9");
  globalThis.dispatchEvent(new PopStateEvent("popstate"));
  expect(replace).toHaveBeenCalledExactlyOnceWith("/cgi-bin/new-client?contest_id=9");
});

test("better-judge:look updates only the iframe lang and leaves the host document lang intact", () => {
  document.documentElement.lang = "ru";
  const attach = vi.spyOn(Element.prototype, "attachShadow");
  const { leave, send } = open();
  const root: unknown = attach.mock.results[0]?.value;
  expect(root).toBeInstanceOf(ShadowRoot);
  if (!(root instanceof ShadowRoot)) {
    throw new TypeError("Missing app shadow root");
  }
  send(ready);
  const frame = root.querySelector("iframe");
  send({ type: "better-judge:look", title: "App", icon: "data:,", lang: "en" });
  expect(frame?.getAttribute("lang")).toBe("en");
  expect(document.documentElement.lang).toBe("ru");
  leave();
});
