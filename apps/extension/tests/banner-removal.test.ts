// @vitest-environment jsdom
import { expect, test, vi } from "vitest";

const { addListener, removeListener } = vi.hoisted(() => ({
  addListener: vi.fn<(listener: (message: unknown) => void) => void>(),
  removeListener: vi.fn(),
}));
vi.mock("@wxt-dev/browser", () => ({
  browser: { runtime: { onMessage: { addListener, removeListener } } },
}));
vi.mock("wxt/utils/define-unlisted-script", () => ({
  defineUnlistedScript: (run: () => void) => run,
}));
vi.mock("../src/page/judge-page.ts", () => ({
  readJudgePage: () => ({
    instance: { origin: "https://judge.example", entryPath: "/new-client" },
  }),
}));

test("an injected script removes only its own revoked banner without dismissing it", async () => {
  const { default: run } = await import("../src/entrypoints/banner.ts");
  (run as unknown as () => void)();
  const remove = addListener.mock.calls[0]?.[0];
  const banner = document.querySelector("better-judge-banner");
  expect(banner).not.toBeNull();
  remove?.({ type: "remove-banner", origins: ["https://other.example/*"] });
  expect(banner?.isConnected).toBe(true);
  remove?.({ type: "remove-banner", origins: ["https://judge.example/*"] });
  expect(banner?.isConnected).toBe(false);
  expect(removeListener).toHaveBeenCalledExactlyOnceWith(remove);
  expect(sessionStorage).toHaveLength(0);
});

test("reinjection and external removal release old listeners", async () => {
  const { default: run } = await import("../src/entrypoints/banner.ts");
  const inject = run as unknown as () => void;
  const count = removeListener.mock.calls.length;
  inject();
  inject();
  await Promise.resolve();
  expect(removeListener).toHaveBeenCalledTimes(count + 1);
  document.querySelector("better-judge-banner")?.remove();
  await Promise.resolve();
  expect(removeListener).toHaveBeenCalledTimes(count + 2);
});

test("a throwing sessionStorage getter cannot stop the injected script", async () => {
  const storage = vi.spyOn(globalThis, "sessionStorage", "get").mockImplementation(() => {
    throw new DOMException("blocked", "SecurityError");
  });
  try {
    vi.resetModules();
    const { default: run } = await import("../src/entrypoints/banner.ts");
    (run as unknown as () => void)();
    expect(storage).toHaveBeenCalled();
    expect(document.querySelector("better-judge-banner")).not.toBeNull();
  } finally {
    storage.mockRestore();
    document.querySelector("better-judge-banner")?.remove();
  }
});
