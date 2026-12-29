// @vitest-environment jsdom
import { expect, test, vi } from "vitest";

import { accountMirror, installAccountMirror } from "../src/storage/account-mirror.ts";
import { createMemoryStorage } from "../src/storage/web-storage.ts";

const { listen, send } = vi.hoisted(() => ({
  listen: vi.fn<(handler: (changes: object) => void) => void>(),
  send: vi.fn<() => Promise<unknown>>(),
}));
vi.mock("@wxt-dev/browser", () => ({
  browser: {
    runtime: { sendMessage: send },
    storage: {
      local: { get: () => Promise.resolve({}), onChanged: { addListener: listen } },
    },
  },
}));

test.each([true, false])(
  "account reconciliation survives an intervening deletion (accepted: %s)",
  async (accepted) => {
    const local = createMemoryStorage();
    const report = vi.fn();
    const name = "bj:account:test";
    await installAccountMirror(local, name, report);
    const storage = accountMirror(local);
    const write = Promise.withResolvers<boolean>();
    send.mockReturnValueOnce(write.promise).mockResolvedValueOnce({ account: null });
    const changed = listen.mock.lastCall?.[0];
    const event = vi.fn();
    globalThis.addEventListener("storage", event);
    storage.setItem(name, "private");
    expect(local.getItem(name)).toBeNull();
    changed?.({ [`app:${name}`]: {} });
    expect(event).not.toHaveBeenCalled();
    if (accepted) {
      write.resolve(true);
    } else {
      write.reject(new Error("private"));
    }
    await vi.waitFor(() => {
      expect(event).toHaveBeenCalledOnce();
    });
    expect(storage.getItem(name)).toBeNull();
    expect(JSON.stringify(report.mock.calls)).not.toContain("private");
    send.mockResolvedValueOnce({ account: "replacement" });
    changed?.({ [`app:${name}`]: {} });
    await vi.waitFor(() => {
      expect(storage.getItem(name)).toBe("replacement");
    });
    expect(event).toHaveBeenCalledTimes(2);
    globalThis.removeEventListener("storage", event);
  },
);

test("a pure write failure keeps the accepted session in memory while a conflict syncs to disk", async () => {
  const local = createMemoryStorage();
  const report = vi.fn();
  const name = "bj:account:test";
  await installAccountMirror(local, name, report);
  const storage = accountMirror(local);
  const event = vi.fn();
  globalThis.addEventListener("storage", event);

  send.mockRejectedValueOnce(new Error("quota"));
  storage.setItem(name, "alice-session");
  await vi.waitFor(() => {
    expect(report).toHaveBeenCalledWith("Не удалось сохранить сессию eJudge");
  });
  expect(storage.getItem(name)).toBe("alice-session");
  expect(event).not.toHaveBeenCalled();

  send.mockResolvedValueOnce({ ok: false, reason: "conflict", account: "carol-session" });
  storage.setItem(name, "alice-retry");
  await vi.waitFor(() => {
    expect(event).toHaveBeenCalledOnce();
  });
  expect(storage.getItem(name)).toBe("carol-session");
  globalThis.removeEventListener("storage", event);
});
