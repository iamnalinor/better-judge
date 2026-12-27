// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { BrowserOperations } from "../src/permissions/browser-operations.tsx";
import { AutoOpenToggle } from "../src/popup/auto-open-toggle.tsx";

const { sendMessage, addListener, get } = vi.hoisted(() => ({
  addListener: vi.fn<(listen: (changes: object) => void) => void>(),
  get: vi.fn<() => Promise<object>>().mockResolvedValue({}),
  sendMessage: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("@wxt-dev/browser", () => {
  const granted = ["https://judge.example/*"];
  const event = { addListener: vi.fn(), removeListener: vi.fn() };
  return {
    browser: {
      permissions: {
        contains: vi.fn(
          ({ origins }: { origins: string[] }): Promise<boolean> =>
            Promise.resolve(origins.every((origin) => granted.includes(origin))),
        ),
        getAll: vi.fn().mockResolvedValue({ origins: granted }),
        onAdded: event,
        onRemoved: event,
      },
      runtime: { getManifest: () => ({}), sendMessage },
      storage: { local: { get, onChanged: { addListener, removeListener: vi.fn() } } },
    },
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("a failed setting write leaves the confirmed checkbox unchanged", async () => {
  sendMessage.mockResolvedValueOnce({ error: "storage.local.set: quota" });
  render(
    <BrowserOperations>
      <AutoOpenToggle pattern="https://judge.example/*" />
    </BrowserOperations>,
  );
  const toggle = await screen.findByRole<HTMLInputElement>("checkbox");
  await waitFor(() => {
    expect(toggle.disabled).toBe(false);
  });
  fireEvent.click(toggle);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("quota");
  expect(toggle.checked).toBe(false);
});

test("an unrelated storage change does not refresh site preferences", async () => {
  render(
    <BrowserOperations>
      <AutoOpenToggle pattern="https://judge.example/*" />
    </BrowserOperations>,
  );
  const toggle = await screen.findByRole<HTMLInputElement>("checkbox");
  await waitFor(() => {
    expect(toggle.disabled).toBe(false);
  });
  const listener = addListener.mock.calls.at(-1)?.[0];
  expect(listener).toBeDefined();
  get.mockClear();
  listener?.({ draft: {} });
  expect(get).not.toHaveBeenCalled();
});
