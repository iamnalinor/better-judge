// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { pageState } from "../src/page/document-state.ts";

type Message = (message: unknown, sender: object, respond: (isDone: boolean) => void) => void;
const { messages, sendMessage } = vi.hoisted(() => ({
  sendMessage: vi.fn<(message: unknown) => Promise<unknown>>(),
  messages: { addListener: vi.fn<(listen: Message) => void>(), removeListener: vi.fn() },
}));
vi.mock("@wxt-dev/browser", () => ({
  browser: {
    runtime: { onMessage: messages, sendMessage, getURL: () => "about:blank" },
  },
}));

const banner = () => document.querySelector("better-judge-banner");
const inject = async () => {
  const { default: page } = await import("../src/entrypoints/page.ts");
  await page.main();
  await vi.waitFor(() => {
    expect(banner()).not.toBeNull();
  });
};
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  sendMessage.mockImplementation((message) =>
    Promise.resolve(
      message === "page-settings" ? { isAutoOpen: false, isBannerHidden: false } : true,
    ),
  );
  history.replaceState(null, "", "/new-client?contest_id=7");
  document.body.innerHTML =
    '<form method="post"><input type="hidden" name="contest_id" value="7"><input name="login"><input type="password" name="password"></form>';
});
afterEach(() => {
  vi.restoreAllMocks();
  banner()?.remove();
  sessionStorage.clear();
  Reflect.deleteProperty(globalThis, "betterJudgePage");
});

test("reinjection keeps one listener and revocation only removes its own banner without dismissing it", async () => {
  await inject();
  await inject();
  expect(messages.addListener).toHaveBeenCalledOnce();
  const receive = messages.addListener.mock.calls[0]?.[0];
  const respond = vi.fn();
  sendMessage.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  receive?.({ type: "revoke" }, {}, respond);
  await vi.waitFor(() => {
    expect(respond).toHaveBeenCalledWith(false);
  });
  expect(banner()).not.toBeNull();
  receive?.({ type: "revoke" }, {}, respond);
  await vi.waitFor(() => {
    expect(banner()).toBeNull();
  });
  expect(messages.removeListener).toHaveBeenCalledExactlyOnceWith(receive);
  expect(sessionStorage).toHaveLength(0);
});

test("banner setting message updates the banner without reinjection", async () => {
  await inject();
  const first = banner();
  const receive = messages.addListener.mock.calls[0]?.[0];
  receive?.({ type: "banner-setting", isHidden: true }, {}, vi.fn());
  expect(banner()).toBeNull();
  receive?.({ type: "banner-setting", isHidden: false }, {}, vi.fn());
  await vi.waitFor(() => {
    expect(banner()).not.toBeNull();
  });
  expect(banner()).not.toBe(first);
});

test("a throwing sessionStorage getter cannot stop the injected script", async () => {
  const storage = vi.spyOn(globalThis, "sessionStorage", "get").mockImplementation(() => {
    throw new DOMException("blocked", "SecurityError");
  });
  await inject();
  expect(storage).toHaveBeenCalled();
});

test("a persisted banner checks access and detaches after a missed revoke", async () => {
  await inject();
  sendMessage.mockResolvedValue(false);
  globalThis.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  await vi.waitFor(() => {
    expect(banner()).toBeNull();
  });
  expect(messages.removeListener).toHaveBeenCalled();
});

test("returning in another document also releases the restored frame", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  await inject();
  const { handleTabMessage } = await import("../src/page/judge-tab.ts");
  const { appSearch } = await import("../src/domain/app-address.ts");
  const search = appSearch({
    instance: { origin: location.origin, entryPath: "/new-client" },
    contestId: "7",
  });
  handleTabMessage({ type: "replace", token: pageState.token, search }, {}, vi.fn());
  expect(document.querySelector("better-judge-app")).not.toBeNull();
  sessionStorage.setItem("better-judge:stay", "1");
  sendMessage.mockResolvedValue(true);
  globalThis.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  await vi.waitFor(() => {
    expect(document.querySelector("better-judge-app")).toBeNull();
  });
  vi.unstubAllGlobals();
});
