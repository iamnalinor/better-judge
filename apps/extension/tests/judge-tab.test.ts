// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { appSearch } from "../src/domain/app-address.ts";
import { handleTabMessage, offerApp } from "../src/page/judge-tab.ts";

vi.mock("@wxt-dev/browser", () => ({
  browser: {
    runtime: { getURL: () => "about:blank" },
    storage: { local: { get: vi.fn().mockResolvedValue({}) } },
  },
}));

const address = { instance: { origin: location.origin, entryPath: "/new-client" }, contestId: "7" };
const message = { type: "replace", search: appSearch(address) };

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  document.body.innerHTML =
    '<form method="post"><input type="hidden" name="contest_id" value="7"><input name="login"><input type="password" name="password"></form>';
});
afterEach(() => {
  vi.unstubAllGlobals();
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
