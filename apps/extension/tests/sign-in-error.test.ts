// @vitest-environment jsdom
import { expect, test, vi } from "vitest";

import { createJudgeApp } from "../src/app/create-judge-app.ts";

const { sendMessage, sessions } = vi.hoisted(() => ({
  sendMessage: vi.fn<() => Promise<unknown>>(),
  sessions: new Set<() => void>(),
}));
vi.mock("@wxt-dev/browser", () => ({
  browser: {
    storage: {
      local: {
        get: () => Promise.resolve({ "interface-language": "ru" }),
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    },
    runtime: { getURL: () => location.href, sendMessage },
  },
}));
vi.mock("@better-judge/runner", () => ({ createRunner: () => ({ dispose: vi.fn() }) }));
vi.mock("@better-judge/ui", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  createContestApp: () => ({
    getActiveUser: () => ({ id: "1" }),
    subscribeSessions: (listener: () => void) => {
      sessions.add(listener);
      return () => sessions.delete(listener);
    },
    dispose: vi.fn(),
    queryClient: { clear: vi.fn() },
  }),
}));

test("the running application shows a failed preference write after sign-in", async () => {
  document.body.innerHTML = '<div id="root"></div>';
  sendMessage.mockResolvedValue({ error: "Error: quota" });
  const { dispose } = createJudgeApp({ origin: "https://judge.test", entryPath: "/new-client" });
  for (const listener of sessions) {
    listener();
  }
  await vi.waitFor(() => {
    expect(document.querySelector('[role="alert"] code')?.textContent).toBe(
      "first-sign-in: Error: quota",
    );
  });
  expect(document.querySelector('[title="Скопировать ошибку"]')).not.toBeNull();
  dispose();
  sendMessage.mockResolvedValue(true);
  const reopened = createJudgeApp({ origin: "https://judge.test", entryPath: "/new-client" });
  for (const listener of sessions) {
    listener();
  }
  await vi.waitFor(() => {
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });
  reopened.dispose();
});
