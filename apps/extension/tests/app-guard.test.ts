// @vitest-environment jsdom
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";

type Listener = (
  message: unknown,
  sender: { id: string },
  respond: (isSaved: boolean) => void,
) => void;
const { addListener, get, sendMessage, connected, takeFilledLogin } = vi.hoisted(() => ({
  get: vi.fn<() => Promise<Record<string, unknown>>>(),
  sendMessage: vi.fn<() => Promise<unknown>>(),
  connected: vi.fn(),
  addListener: vi.fn<(listen: Listener) => void>(),
  takeFilledLogin: vi
    .fn<(address: unknown, writer: string) => Promise<boolean>>()
    .mockResolvedValue(true),
}));

vi.mock("@wxt-dev/browser", () => ({
  browser: {
    runtime: { id: "extension", sendMessage, onMessage: { addListener } },
    storage: { local: { get, onChanged: { removeListener: vi.fn(), addListener: vi.fn() } } },
  },
}));
vi.mock("../src/styles.css", () => ({}));
vi.mock("../src/app/embedding.ts", () => ({
  isEmbedded: true,
  connectToPage: connected,
  takeFilledLogin,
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
  const stored = Promise.withResolvers<Record<string, unknown>>();
  get.mockReturnValue(stored.promise);
  await import("../src/entrypoints/app/main.tsx");
  await vi.waitFor(() => {
    expect(addListener).toHaveBeenCalledOnce();
  });
  const writer = takeFilledLogin.mock.calls[0]?.[1];
  expect(writer).toBeTruthy();
  const respond = vi.fn();
  const check = (id = writer) =>
    addListener.mock.calls[0]?.[0]({ type: "is-saved", writer: id }, { id: "extension" }, respond);
  check("other");
  expect(respond).not.toHaveBeenCalled();
  check();
  expect(respond).toHaveBeenLastCalledWith(true);
  stored.resolve({});
  await vi.waitFor(() => {
    expect(connected).toHaveBeenCalledOnce();
  });
  const draft = "bj:draft:1";
  const slowWrite = Promise.withResolvers<unknown>();
  sendMessage.mockReturnValueOnce(slowWrite.promise);
  localStorage.setItem(draft, "uploaded");
  // User text is guarded immediately while its write is still in flight.
  expect(isGuarded()).toBe(true);
  check();
  expect(respond).toHaveBeenLastCalledWith(false);
  slowWrite.resolve({ error: "Error: refused" });
  await vi.waitFor(() => {
    expect(isGuarded()).toBe(true);
  });
  check();
  expect(respond).toHaveBeenLastCalledWith(false);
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
  check();
  expect(respond).toHaveBeenLastCalledWith(true);
  const copy = document.querySelector('[title="Copy error"]');
  if (copy === null) {
    throw new Error("Missing copy button");
  }
  await user.click(copy);
  expect(await navigator.clipboard.readText()).toBe(cause);
});
