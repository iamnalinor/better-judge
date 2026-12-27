// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";

const { isFrameAllowed, notifyPage } = vi.hoisted(() => ({
  isFrameAllowed: vi.fn<() => Promise<boolean>>(),
  notifyPage: vi.fn(),
}));

vi.mock("@wxt-dev/browser", () => ({
  browser: {
    storage: { local: { get: vi.fn().mockResolvedValue({}), onChanged: { addListener: vi.fn() } } },
  },
}));
vi.mock("../src/styles.css", () => ({}));
vi.mock("../src/app/embedding.ts", () => ({
  isEmbedded: true,
  connectToPage: vi.fn(),
  takeFilledLogin: vi.fn(),
  isFrameAllowed,
  notifyPage,
}));
vi.mock("../src/app/app-root.tsx", () => ({
  AppRoot: () => {
    throw new Error("first render failed");
  },
  ForeignPage: () => null,
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
  notifyPage.mockClear();
});

test.each([true, false])("a failed start releases the host (allowed: %s)", async (isAllowed) => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  document.body.innerHTML = '<div id="root"></div>';
  vi.stubGlobal("localStorage", localStorage);
  vi.stubGlobal("sessionStorage", sessionStorage);
  history.replaceState(null, "", "/app.html?server=https://judge.test/new-client");
  isFrameAllowed.mockResolvedValue(isAllowed);
  await import("../src/entrypoints/app/main.tsx");
  await vi.waitFor(() => {
    expect(notifyPage.mock.calls).toEqual([[expect.anything(), "better-judge:failed"]]);
  });
});

test("the system theme still applies when the localStorage getter throws", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.spyOn(globalThis, "localStorage", "get").mockImplementation(() => {
    throw new DOMException("blocked", "SecurityError");
  });
  const { default: early } = await import("../src/entrypoints/early.ts");
  await early.main();
  expect(document.documentElement.dataset["theme"]).toBe("dark");
});
