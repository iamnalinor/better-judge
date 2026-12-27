// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { AccessButton } from "../src/permissions/access-button.tsx";
import { BrowserOperations } from "../src/permissions/browser-operations.tsx";
import { AutoOpenToggle } from "../src/popup/auto-open-toggle.tsx";

const { request, sendMessage, addListener, get } = vi.hoisted(() => ({
  addListener: vi.fn<(listen: (changes: object) => void) => void>(),
  get: vi.fn<() => Promise<object>>().mockResolvedValue({}),
  request: vi.fn<() => Promise<boolean>>(),
  sendMessage: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("@wxt-dev/browser", () => {
  const event = { addListener: vi.fn(), removeListener: vi.fn() };
  return {
    browser: {
      permissions: {
        request,
        getAll: async () => await Promise.resolve({ origins: ["https://judge.example/*"] }),
        onAdded: event,
        onRemoved: event,
      },
      runtime: { getManifest: () => ({}), sendMessage },
      storage: { local: { get, onChanged: { addListener, removeListener: vi.fn() } } },
    },
  };
});

vi.mock("@better-judge/ui", async () => ({
  // eslint-disable-next-line import-x/no-relative-packages -- Exercise the real panel without loading the editor and runner in jsdom.
  ...(await import("../../../packages/ui/src/kit/feedback/error-panel.tsx")),
  Button: "button",
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test.each(["permissions.request", "storage.session.set"])(
  "shows and copies the reason for %s",
  async (operation) => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue();
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const error = new Error(
      `${operation} busy https://judge.example/?SID=one&EJSID=two&token=three password=four Cookie: five\nAuthorization: six`,
    );
    if (operation === "permissions.request") {
      request.mockRejectedValueOnce(error);
    } else {
      request.mockResolvedValueOnce(true);
    }
    render(
      <BrowserOperations>
        <AccessButton
          instance={{ origin: "https://judge.example", entryPath: "/new-client" }}
          onDecision={async (decision) => {
            await decision;
            throw error;
          }}
        >
          Allow
        </AccessButton>
      </BrowserOperations>,
    );
    fireEvent.click(screen.getByText("Allow"));
    const alert = await screen.findByRole("alert");
    const visible = alert.querySelector("code")?.textContent;
    expect(visible).toContain(`${operation} busy`);
    expect(visible).not.toMatch(/one|two|three|four|five|six/u);
    fireEvent.click(screen.getByTitle("Скопировать ошибку"));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(visible);
    });
  },
);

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
