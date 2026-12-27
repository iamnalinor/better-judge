// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";

import { hostPattern } from "../src/domain/judge-address.ts";
import page from "../src/entrypoints/page.ts";

const { get } = vi.hoisted(() => ({ get: vi.fn<() => Promise<Record<string, unknown>>>() }));

vi.mock("@wxt-dev/browser", () => ({
  browser: {
    runtime: { onMessage: { addListener: vi.fn() } },
    storage: { local: { get, onChanged: { addListener: vi.fn() } } },
  },
}));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(globalThis, "betterJudgePage");
});

test("a hung preference read cannot leave a hidden form or replace it after the deadline", async () => {
  vi.useFakeTimers();
  const pending = Promise.withResolvers<Record<string, unknown>>();
  get.mockReturnValue(pending.promise);
  vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
  history.replaceState(null, "", "/new-client?contest_id=1");
  document.body.innerHTML =
    '<form method="post"><input name="login"><input type="password" name="password"><input type="hidden" name="contest_id" value="1"></form>';
  await page.main();
  const { style } = document.documentElement;
  expect(style.visibility).toBe("hidden");
  await vi.advanceTimersByTimeAsync(10_000);
  expect(style.visibility).toBe("");
  pending.resolve({ "auto-open": { [hostPattern(location)]: true } });
  await vi.advanceTimersByTimeAsync(0);
  document.dispatchEvent(new Event("DOMContentLoaded"));
  await vi.advanceTimersByTimeAsync(0);
  expect(document.querySelector("better-judge-app")).toBeNull();
  expect(style.visibility).toBe("");
});
