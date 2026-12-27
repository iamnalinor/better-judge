// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { SettingsView } from "../src/settings/settings-view.tsx";

const { get, remove, sendMessage, addListener } = vi.hoisted(() => ({
  get: vi.fn(),
  remove: vi.fn(),
  sendMessage: vi.fn(),
  addListener: vi.fn<(handler: (changes: object) => void) => void>(),
}));
vi.mock("@wxt-dev/browser", () => {
  const change = { addListener: vi.fn(), removeListener: vi.fn() };
  return {
    browser: {
      runtime: { sendMessage, getManifest: () => ({}) },
      permissions: {
        remove,
        getAll: vi.fn().mockResolvedValue({ origins: ["https://judge.example/*"] }),
        onAdded: change,
        onRemoved: change,
      },
      storage: { local: { get, onChanged: { ...change, addListener } } },
    },
  };
});
beforeEach(() => {
  get.mockResolvedValue({});
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

test.each(["read", "write", "remove"])("shows and copies a %s failure", async (stage) => {
  const user = userEvent.setup();
  const message = `${stage} failed SID=private`;
  if (stage === "read") {
    get.mockRejectedValue(new Error(message));
  }
  remove.mockRejectedValue(new Error(message));
  sendMessage.mockResolvedValue({ error: message });
  render(<SettingsView />);
  if (stage === "write") {
    await user.click(
      await screen.findByRole("checkbox", { name: /Показывать кнопку открытия на сайте/u }),
    );
  } else if (stage === "remove") {
    await user.click(await screen.findByRole("button", { name: /Отозвать/u }));
  }
  const text = (await screen.findByRole("alert")).querySelector("code")?.textContent;
  expect(text).toContain(`${stage} failed`);
  expect(text).not.toContain("private");
  await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
  expect(await navigator.clipboard.readText()).toBe(text);
});

test("an older read cannot overwrite the confirmed checkbox", async () => {
  const slow = Promise.withResolvers<object>();
  get
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValue({ "hidden-banners": ["https://judge.example/*"] });
  render(<SettingsView />);
  await act(async () => {
    addListener.mock.calls[0]?.[0]?.({ "hidden-banners": {} });
    await Promise.resolve();
  });
  const toggle = await screen.findByRole("checkbox", {
    name: /Показывать кнопку открытия на сайте/u,
  });
  expect(toggle).toHaveProperty("checked", false);
  await act(async () => {
    slow.resolve({});
    await slow.promise;
  });
  expect(toggle).toHaveProperty("checked", false);
});

test("revocation never waits for tabs and locks the button until confirmed", async () => {
  const user = userEvent.setup();
  const decision = Promise.withResolvers<boolean>();
  remove.mockReturnValue(decision.promise);
  render(<SettingsView />);
  const button = await screen.findByRole("button", { name: /Отозвать/u });
  await user.click(button);
  expect(button).toHaveProperty("disabled", true);
  expect(remove).toHaveBeenCalledExactlyOnceWith({ origins: ["https://judge.example/*"] });
  await act(async () => {
    decision.resolve(true);
    await decision.promise;
  });
  await screen.findByText("Доступ к judge.example отозван");
});

test("a stale read failure cannot replace a newer successful read", async () => {
  const slow = Promise.withResolvers<object>();
  get.mockReturnValueOnce(slow.promise);
  render(<SettingsView />);
  await act(async () => {
    addListener.mock.calls[0]?.[0]?.({ "hidden-banners": {} });
    await Promise.resolve();
  });
  await screen.findByRole("checkbox", { name: /Показывать кнопку открытия на сайте/u });
  await act(async () => {
    slow.reject(new Error("Old failure"));
    await Promise.resolve();
  });
  expect(screen.queryByRole("alert")).toBeNull();
});
