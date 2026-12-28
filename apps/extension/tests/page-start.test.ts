// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";

import { appSearch } from "../src/domain/app-address.ts";
import * as original from "../src/domain/original-page.ts";
import page from "../src/entrypoints/page.ts";
import { pageState } from "../src/page/document-state.ts";
import { handleTabMessage } from "../src/page/judge-tab.ts";
import { APP_STATE } from "../src/page/view.ts";

const { sendMessage } = vi.hoisted(() => ({
  sendMessage: vi.fn<(message: unknown) => Promise<unknown>>(),
}));

const defaultSettings = { isAutoOpen: false, isBannerHidden: false };

vi.mock("@wxt-dev/browser", () => ({
  browser: {
    runtime: {
      sendMessage,
      getURL: () => "about:blank",
      onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  },
}));

afterEach(() => {
  document.querySelector("better-judge-banner")?.remove();
  sendMessage.mockReset();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  Reflect.deleteProperty(globalThis, "betterJudgePage");
});

test("a hung preference read offers the banner after the deadline before resolving", async () => {
  vi.useFakeTimers();
  const pending = Promise.withResolvers<unknown>();
  let reads = 0;
  sendMessage.mockImplementation(async (message) => {
    if (message !== "page-settings") {
      return true;
    }
    reads += 1;
    return reads === 1 ? await pending.promise : defaultSettings;
  });
  vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
  history.replaceState(null, "", "/new-client?contest_id=1");
  document.body.innerHTML =
    '<form method="post"><input name="login"><input type="password" name="password"><input type="hidden" name="contest_id" value="1"></form>';
  await page.main();
  const { style } = document.documentElement;
  expect(style.visibility).toBe("hidden");
  document.dispatchEvent(new Event("DOMContentLoaded"));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(style.visibility).toBe("");
  expect(document.querySelector("better-judge-app")).toBeNull();
  expect(document.querySelector("better-judge-banner")).not.toBeNull();
  expect(sessionStorage.getItem("better-judge:stay")).toBeNull();
  pending.resolve({ isAutoOpen: true, isBannerHidden: false });
  await vi.advanceTimersByTimeAsync(0);
  expect(document.querySelector("better-judge-app")).toBeNull();
  expect(style.visibility).toBe("");
  expect(document.querySelector("better-judge-banner")).not.toBeNull();
});

test("a late injection on grant keeps the short address until the popup replaces the document", async () => {
  vi.useFakeTimers();
  sendMessage.mockResolvedValue(defaultSettings);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const fallback = vi.spyOn(original, "sitePageUrl");
  const url = "/new-client#/contests/7";
  history.replaceState(null, "", url);
  document.body.textContent = "Invalid contest";
  await page.main();
  await vi.advanceTimersByTimeAsync(0);
  expect(fallback).not.toHaveBeenCalled();
  expect(location.href).toBe(location.origin + url);
  const search = appSearch({
    instance: { origin: location.origin, entryPath: "/new-client" },
    contestId: "7",
  });
  const reply = vi.fn();
  handleTabMessage({ type: "replace", token: pageState.token, search }, {}, reply);
  expect(reply).toHaveBeenCalledWith(true);
  expect(document.querySelector("better-judge-app")).not.toBeNull();
  expect(sessionStorage.getItem("better-judge:stay")).toBeNull();
  const replace = vi.fn();
  vi.stubGlobal("location", Object.assign(new URL(location.href), { replace }));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(replace).toHaveBeenCalledExactlyOnceWith(
    `${location.origin}/new-client?contest_id=7#better-judge-recover`,
  );
  expect(document.querySelector("better-judge-app")).toBeNull();
  expect(sessionStorage.getItem("better-judge:stay")).toBeNull();
});

test("reinjection replaces the previous extension's frame but preserves a live one", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  sendMessage.mockResolvedValue(defaultSettings);
  history.replaceState(APP_STATE, "", "/new-client#/contests/7");
  document.body.innerHTML =
    '<form method="post"><input type="hidden" name="contest_id" value="7"><input name="login"><input type="password" name="password"></form>';
  const stale = document.createElement("better-judge-app");
  stale.dataset["title"] = "Original";
  document.documentElement.append(stale);
  document.documentElement.style.cssText = "visibility:hidden!important; overflow:hidden!important";
  await page.main();
  await vi.waitFor(() => {
    expect(stale.isConnected).toBe(false);
    expect(document.querySelector("better-judge-app")).not.toBeNull();
  });
  const live = document.querySelector("better-judge-app");
  await page.main();
  expect(document.querySelector("better-judge-app")).toBe(live);
  const respond = vi.fn<(isDone: boolean) => void>();
  handleTabMessage(
    {
      type: "return-to-site",
      token: pageState.token,
      search: appSearch({
        instance: { origin: location.origin, entryPath: "/new-client" },
        contestId: "7",
      }),
    },
    {},
    respond,
  );
  expect(respond).toHaveBeenCalledWith(true);
  expect(document.title).toBe("Original");
  expect(document.documentElement.style.visibility).toBe("");
  expect(document.documentElement.style.overflow).toBe("");
  expect(document.querySelector("better-judge-app")).toBeNull();
});

test("the deadline can restore a short URL even before the document finishes parsing", async () => {
  vi.useFakeTimers();
  vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
  history.replaceState(APP_STATE, "", "/new-client#/contests/7");
  document.body.textContent = "Invalid contest";
  const replace = vi.fn();
  vi.stubGlobal("location", Object.assign(new URL(location.href), { replace }));
  await page.main();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(replace).toHaveBeenCalledExactlyOnceWith(
    `${location.origin}/new-client?contest_id=7#better-judge-recover`,
  );
  document.dispatchEvent(new Event("DOMContentLoaded"));
  await vi.advanceTimersByTimeAsync(0);
  expect(document.querySelector("better-judge-app")).toBeNull();
});

const hasBanner = () => document.querySelector("better-judge-banner") !== null;

test("access granted again after a revocation revives the same document", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  sendMessage.mockImplementation((message) =>
    Promise.resolve(message === "page-settings" ? defaultSettings : true),
  );
  history.replaceState(null, "", "/new-client?contest_id=7");
  document.body.innerHTML =
    '<form method="post"><input type="hidden" name="contest_id" value="7"><input name="login"><input type="password" name="password"></form>';
  await page.main();
  await vi.waitFor(() => {
    expect(hasBanner()).toBe(true);
  });
  sendMessage.mockResolvedValueOnce(false);
  handleTabMessage({ type: "revoke" }, {}, vi.fn());
  await vi.waitFor(() => {
    expect(hasBanner()).toBe(false);
  });
  await page.main();
  await vi.waitFor(() => {
    expect(hasBanner()).toBe(true);
  });
  const search = appSearch({
    instance: { origin: location.origin, entryPath: "/new-client" },
    contestId: "7",
  });
  const reply = vi.fn();
  handleTabMessage({ type: "replace", token: pageState.token, search }, {}, reply);
  expect(reply).toHaveBeenCalledWith(true);
  expect(document.querySelector("better-judge-app")).not.toBeNull();
  handleTabMessage({ type: "return-to-site", token: pageState.token, search }, {}, reply);
  expect(document.querySelector("better-judge-app")).toBeNull();
});

test("the mark of a return to the front page leaves the address", async () => {
  sendMessage.mockResolvedValue(defaultSettings);
  history.replaceState(null, "", "/#better-judge-return");
  document.body.textContent = "Contests";
  await page.main();
  await vi.waitFor(() => {
    expect(location.href).toBe(`${location.origin}/`);
  });
  expect(sessionStorage).toHaveLength(0);
});

test("first load of a short URL recovers after timeout before parsing finishes", async () => {
  vi.useFakeTimers();
  sendMessage.mockResolvedValue({ isAutoOpen: true, isBannerHidden: false });
  vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
  history.replaceState(null, "", "/new-client#/contests/7");
  document.body.textContent = "Invalid contest";
  const replace = vi.fn();
  vi.stubGlobal("location", Object.assign(new URL(location.href), { replace }));
  await page.main();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(replace).toHaveBeenCalledExactlyOnceWith(
    `${location.origin}/new-client?contest_id=7#better-judge-recover`,
  );
  document.dispatchEvent(new Event("DOMContentLoaded"));
  await vi.advanceTimersByTimeAsync(0);
  expect(document.querySelector("better-judge-app")).toBeNull();
});

test("return mark cleanup leaves unrelated pages and their history state untouched", async () => {
  sendMessage.mockResolvedValue(defaultSettings);
  const siteState = { chapter: 17 };
  history.replaceState(siteState, "", "/article?lang=ru&chapter=17#better-judge-return");
  document.body.textContent = "Article";
  await page.main();
  await vi.waitFor(() => {
    expect(location.pathname + location.search + location.hash).toBe(
      "/article?lang=ru&chapter=17#better-judge-return",
    );
  });
  expect(history.state).toEqual(siteState);
});

test("a slow matching form offers the app after the deadline without opening or redirecting", async () => {
  vi.useFakeTimers();
  sendMessage.mockResolvedValue(defaultSettings);
  vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
  history.replaceState(APP_STATE, "", "/new-client#/contests/7");
  const replace = vi.fn();
  vi.stubGlobal("location", Object.assign(new URL(location.href), { replace }));
  document.body.innerHTML =
    '<form method="post"><input type="hidden" name="contest_id" value="7"><input name="login"><input type="password" name="password"></form>';
  await page.main();
  await vi.advanceTimersByTimeAsync(10_000);
  document.dispatchEvent(new Event("DOMContentLoaded"));
  await vi.advanceTimersByTimeAsync(0);
  expect(document.querySelector("better-judge-banner")).not.toBeNull();
  expect(document.querySelector("better-judge-app")).toBeNull();
  expect(sessionStorage.getItem("better-judge:stay")).toBeNull();
  expect(replace).not.toHaveBeenCalled();
});

test.each(["auto-open", "hidden-banners", "return"])(
  "a failed %s preference read keeps the form and reports its operation privately",
  async (step) => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
    history.replaceState(null, "", "/new-client?contest_id=7");
    document.body.innerHTML =
      '<form method="post"><input type="hidden" name="contest_id" value="7"><input name="login"><input type="password" name="password"></form>';
    let reads = 0;
    sendMessage.mockImplementation((message) => {
      if (message !== "page-settings") {
        return Promise.resolve(true);
      }
      reads += 1;
      return step !== "auto-open" && reads === 1
        ? Promise.resolve({ isAutoOpen: step === "return", isBannerHidden: false })
        : Promise.reject(new Error("storage blocked SID=marker"));
    });
    await page.main();
    await vi.advanceTimersByTimeAsync(0);
    document.dispatchEvent(new Event("DOMContentLoaded"));
    await vi.advanceTimersByTimeAsync(0);
    expect(document.querySelector("better-judge-app") !== null).toBe(step === "return");
    if (step === "return") {
      const search = appSearch({
        instance: { origin: location.origin, entryPath: "/new-client" },
        contestId: "7",
      });
      handleTabMessage({ type: "return-to-site", token: pageState.token, search }, {}, vi.fn());
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(document.querySelector("better-judge-app")).toBeNull();
    expect(document.documentElement.style.visibility).toBe("");
    expect(document.querySelector("form")).not.toBeNull();
    expect(sendMessage).toHaveBeenCalledWith({
      type: "startup-error",
      error: "page-settings: Error: storage blocked SID=[скрыто]",
    });
  },
);

test.each(["/crm/new-client-report", "/new-judge", "/new-master.cgi", "/crm?next=/new-client"])(
  "does not install listeners at %s",
  async (path) => {
    history.replaceState(null, "", path);
    await page.main();
    expect("betterJudgePage" in globalThis).toBe(false);
    expect(sendMessage).not.toHaveBeenCalled();
  },
);
