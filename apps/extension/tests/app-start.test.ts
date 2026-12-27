// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";

type Listener = (changes: Record<string, { newValue: unknown }>) => void;
const { addListener, get, isFrameAllowed, notifyPage, sendMessage } = vi.hoisted(() => ({
  addListener: vi.fn<(listener: Listener) => void>(),
  get: vi.fn<() => Promise<Record<string, string>>>().mockResolvedValue({}),
  isFrameAllowed: vi.fn<() => Promise<boolean>>(),
  sendMessage: vi.fn(),
  notifyPage: vi.fn(),
}));

vi.mock("@wxt-dev/browser", () => ({
  browser: { runtime: { sendMessage }, storage: { local: { get, onChanged: { addListener } } } },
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
  sendMessage.mockClear();
});

test.each([true, false])("a failed start releases the host (allowed: %s)", async (isAllowed) => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  document.body.innerHTML = '<div id="root"></div>';
  vi.stubGlobal("localStorage", localStorage);
  vi.stubGlobal("sessionStorage", sessionStorage);
  history.replaceState(
    null,
    "",
    "/app.html?server=https://judge.test/new-client&SID=marker#/contests/7?EJSID=marker",
  );
  isFrameAllowed.mockResolvedValue(isAllowed);
  await import("../src/entrypoints/app/main.tsx");
  expect(location.href.includes("marker")).toBe(false);
  await vi.waitFor(() => {
    const failure = { type: "startup-error", error: "app.html: Error: first render failed" };
    expect(sendMessage.mock.calls).toEqual(isAllowed ? [[failure]] : []);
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

test("the popup keeps a newer theme change while its first read is pending", async () => {
  history.replaceState(null, "", "/popup.html");
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const { APP_PREFIX, THEME_KEY } = await import("../src/domain/app-keys.ts");
  const key = APP_PREFIX + THEME_KEY;
  const read = Promise.withResolvers<Record<string, string>>();
  get.mockReturnValueOnce(read.promise);
  const { default: early } = await import("../src/entrypoints/early.ts");
  await early.main();
  const listener = addListener.mock.lastCall?.[0];
  listener?.({ [key]: { newValue: "dark" } });
  read.resolve({ [key]: "light" });
  await read.promise;
  await Promise.resolve();
  expect(document.documentElement.dataset["theme"]).toBe("dark");
  expect(localStorage.getItem(THEME_KEY)).toBe("dark");
  listener?.({ [key]: { newValue: "other" } });
  expect(document.documentElement.dataset["theme"]).toBe("light");
  expect(localStorage.getItem(THEME_KEY)).toBeNull();
});

test("the popup receives the cause of an initial storage failure", async () => {
  document.body.innerHTML = '<div id="root"></div>';
  history.replaceState(null, "", "/app.html?server=https://judge.test/new-client");
  isFrameAllowed.mockResolvedValue(true);
  get.mockRejectedValueOnce(new Error("storage blocked"));
  await import("../src/entrypoints/app/main.tsx");
  await vi.waitFor(() => {
    expect(sendMessage).toHaveBeenCalledWith({
      type: "startup-error",
      error: "storage.local.get: Error: storage blocked",
    });
    expect(notifyPage).toHaveBeenCalledWith(expect.anything(), "better-judge:failed");
  });
});
