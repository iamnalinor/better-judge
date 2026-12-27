// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";

import { connectToPage, notifyPage } from "../src/app/embedding.ts";

vi.mock("@wxt-dev/browser", () => ({ browser: {} }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("installing history does not signal a mounted screen, and a failed icon still sends titles", async () => {
  const post = vi.spyOn(globalThis, "postMessage").mockImplementation(() => undefined);
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("blocked")));
  const address = { instance: { origin: location.origin, entryPath: "/new-client" } };
  connectToPage(address);
  document.title = "Graphs";
  await vi.waitFor(() => {
    expect(error).toHaveBeenCalledWith(expect.stringContaining("blocked"));
  });
  expect(post).toHaveBeenCalledWith(
    { type: "better-judge:look", title: "Graphs", icon: "" },
    location.origin,
  );
  expect(post).not.toHaveBeenCalledWith({ type: "better-judge:ready" }, location.origin);
  notifyPage(address, "better-judge:ready");
  expect(post).toHaveBeenCalledWith({ type: "better-judge:ready" }, location.origin);
});
