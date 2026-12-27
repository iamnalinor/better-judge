// @vitest-environment jsdom
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";

const { sendMessage, connected } = vi.hoisted(() => ({
  sendMessage: vi.fn<() => Promise<unknown>>(),
  connected: vi.fn(),
}));

vi.mock("@wxt-dev/browser", () => ({
  browser: {
    runtime: { sendMessage },
    storage: { local: { get: vi.fn().mockResolvedValue({}), onChanged: { addListener: vi.fn() } } },
  },
}));
vi.mock("../src/styles.css", () => ({}));
vi.mock("../src/app/embedding.ts", () => ({
  isEmbedded: true,
  connectToPage: connected,
  takeFilledLogin: vi.fn(),
  isFrameAllowed: vi.fn().mockResolvedValue(true),
  notifyPage: vi.fn(),
}));
vi.mock("../src/app/app-root.tsx", () => ({
  AppRoot: () => "Editor",
  ForeignPage: () => null,
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

const isGuarded = () => !globalThis.dispatchEvent(new Event("beforeunload", { cancelable: true }));

test("the app guards refused content without a panel and copies unrelated failures together", async () => {
  const user = userEvent.setup();
  document.body.innerHTML = '<div id="root"></div>';
  vi.stubGlobal("localStorage", localStorage);
  vi.stubGlobal("sessionStorage", sessionStorage);
  history.replaceState(null, "", "/app.html?server=https://judge.test/new-client");
  await import("../src/entrypoints/app/main.tsx");
  await vi.waitFor(() => {
    expect(connected).toHaveBeenCalledOnce();
  });
  const draft = "bj:draft:1";
  sendMessage.mockResolvedValueOnce({ error: "Error: refused" });
  localStorage.setItem(draft, "uploaded");
  expect(isGuarded()).toBe(false);
  await vi.waitFor(() => {
    expect(isGuarded()).toBe(true);
  });
  expect(document.body.textContent).toBe("Editor");
  expect(localStorage.getItem(draft)).toBe("uploaded");
  sendMessage
    .mockResolvedValueOnce({ error: "Error: theme denied" })
    .mockResolvedValueOnce({ error: "Error: compile denied" })
    .mockResolvedValue(true);
  localStorage.setItem("bej-theme", "dark");
  localStorage.setItem("bj:local-compile:1", "-g");
  localStorage.setItem(draft, "saved");
  const cause =
    "theme storage.local.set: Error: theme denied\nlocal-compile storage.local.set: Error: compile denied";
  await vi.waitFor(() => {
    expect(document.querySelector('[role="alert"] code')?.textContent).toBe(cause);
  });
  expect(isGuarded()).toBe(false);
  const copy = document.querySelector('[title="Скопировать ошибку"]');
  if (copy === null) {
    throw new Error("Missing copy button");
  }
  await user.click(copy);
  expect(await navigator.clipboard.readText()).toBe(cause);
});
