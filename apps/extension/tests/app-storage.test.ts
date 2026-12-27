import { describe, expect, test, vi } from "vitest";

import { createAppWrites } from "../src/background/app-writes.ts";
import { type AppStorageApi, openAppStorage, readSavedTheme } from "../src/storage/app-storage.ts";
import { createOnce } from "../src/storage/once.ts";

import { createMemoryStorage } from "../src/storage/web-storage.ts";

const settle = async (): Promise<void> => {
  await new Promise((resolve) => {
    setTimeout(resolve);
  });
};

const createLocal = (initial: Record<string, unknown> = {}) => {
  type Listener = Parameters<AppStorageApi["storage"]["local"]["onChanged"]["addListener"]>[0];
  const saved = new Map(Object.entries(initial));
  const listeners: Listener[] = [];
  const writes: PromiseWithResolvers<undefined>[] = [];
  const pause = async () => {
    const gate = Promise.withResolvers<undefined>();
    writes.push(gate);
    await gate.promise;
  };
  const local = {
    get: vi.fn<(key: null | string) => Promise<Record<string, unknown>>>(() =>
      Promise.resolve(Object.fromEntries(saved)),
    ),
    onChanged: {
      addListener: (listener: Listener) => {
        listeners.push(listener);
      },
    },
    remove: async (key: string) => {
      await pause();
      saved.delete(key);
    },
    set: async (items: Record<string, unknown>) => {
      await pause();
      for (const [key, value] of Object.entries(items)) {
        saved.set(key, value);
      }
    },
  };
  const echo = (key: string, newValue?: unknown): void => {
    for (const listener of listeners) {
      listener({ [key]: { newValue } });
    }
  };
  const report = vi.fn<(failure: string | undefined) => void>();
  const background = vi.fn<(error: unknown) => void>();
  const api = { storage: { local } };
  const write = createAppWrites(local, background);
  const open = async () => await openAppStorage(api, { write, report });
  return { api, background, echo, open, report, saved, writes };
};

describe("storage of the app", () => {
  test("background finishes the last edit after the frame is gone and collapses a burst", async () => {
    const { open, saved, writes } = createLocal({ "auto-open": {} });
    const storage = await open();
    expect(storage.getItem("auto-open")).toBeNull();
    storage.setItem("draft", "p");
    storage.setItem("draft", "pr");
    storage.setItem("draft", "print(1)");
    storage.setItem("other", "x");
    storage.removeItem("other");
    expect(writes).toHaveLength(2);
    expect(storage.getItem("draft")).toBe("print(1)");
    writes[0]?.resolve(undefined);
    writes[1]?.resolve(undefined);
    await settle();
    expect(writes).toHaveLength(4);
    writes[2]?.resolve(undefined);
    writes[3]?.resolve(undefined);
    await settle();
    expect(Object.fromEntries(saved)).toEqual({ "auto-open": {}, "app:draft": "print(1)" });
    expect((await open()).getItem("draft")).toBe("print(1)");
  });

  test("startup changes and deletions win over a stale snapshot", async () => {
    const { echo, open } = createLocal({ "app:draft": "old", "app:removed": "x" });
    const result = open();
    echo("app:draft", "new");
    echo("app:removed");
    const storage = await result;
    expect(storage.getItem("draft")).toBe("new");
    expect(storage.getItem("removed")).toBeNull();
  });

  test("an old echo after both acknowledgements cannot undo the last write", async () => {
    const { echo, open, writes } = createLocal();
    const storage = await open();
    storage.setItem("draft", "a");
    storage.setItem("draft", "ab");
    writes[0]?.resolve(undefined);
    await settle();
    writes[1]?.resolve(undefined);
    await settle();
    echo("app:draft", "a");
    await settle();
    expect(storage.getItem("draft")).toBe("ab");
  });

  test("reconciles an intervening foreign write and ignores an older read", async () => {
    const { api, echo, open, saved, writes } = createLocal();
    const storage = await open();
    storage.setItem("draft", "a");
    writes[0]?.resolve(undefined);
    await Promise.resolve();
    await Promise.resolve();
    saved.set("app:draft", "other");
    echo("app:draft", "other");
    await settle();
    expect(storage.getItem("draft")).toBe("other");
    const slow = Promise.withResolvers<Record<string, unknown>>();
    api.storage.local.get.mockReturnValueOnce(slow.promise);
    echo("app:draft", "other");
    saved.delete("app:draft");
    echo("app:draft");
    await settle();
    slow.resolve({ "app:draft": "other" });
    await settle();
    expect(storage.getItem("draft")).toBeNull();
  });

  test("a failed read cannot silently start a blank workspace", async () => {
    const { api, open } = createLocal();
    api.storage.local.get.mockRejectedValueOnce(new Error("broken"));
    await expect(open()).rejects.toThrow("broken");
  });

  test("keeps a failed upload in memory, reports once and recovers on the next edit", async () => {
    const { background, echo, open, report, writes } = createLocal({ "app:draft": "old" });
    const storage = await open();
    storage.setItem("draft", "uploaded code");
    writes[0]?.reject(new Error("quota"));
    await settle();
    echo("app:draft", "old");
    await settle();
    expect(storage.getItem("draft")).toBe("uploaded code");
    expect(report).toHaveBeenCalledWith(expect.stringContaining("quota"));
    expect(background).toHaveBeenCalledOnce();
    expect(JSON.stringify(report.mock.calls)).not.toContain("uploaded code");
    storage.setItem("draft", "edited");
    writes[1]?.resolve(undefined);
    await settle();
    expect(report).toHaveBeenLastCalledWith(undefined);
    expect((await open()).getItem("draft")).toBe("edited");
  });

  test("enumerates the complete memory store and clears it", () => {
    const storage = createMemoryStorage();
    storage.setItem("marker", "value");
    expect(storage).toHaveLength(1);
    expect(storage.key(0)).toBe("marker");
    expect(storage.key(1)).toBeNull();
    storage.clear();
    expect(storage).toHaveLength(0);
    expect(storage.getItem("marker")).toBeNull();
  });

  test("only accepts known themes", async () => {
    const { api, saved } = createLocal({ "app:bej-theme": "unexpected" });
    expect(await readSavedTheme(api)).toBeUndefined();
    saved.set("app:bej-theme", "dark");
    expect(await readSavedTheme(api)).toBe("dark");
  });
});

test("a value is given once", () => {
  const take = createOnce({ login: "student" });
  expect([take(), take()]).toEqual([{ login: "student" }, undefined]);
  expect(createOnce()()).toBeUndefined();
});

test("separately injected scripts share tab notes when the browser denies sessionStorage", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    get: () => {
      throw new DOMException("blocked", "SecurityError");
    },
  });
  try {
    const { tabMemory } = await import("../src/page/tab-memory.ts");
    tabMemory.setItem("contest", "7");
    vi.resetModules();
    const next = await import("../src/page/tab-memory.ts");
    expect(next.tabMemory.getItem("contest")).toBe("7");
  } finally {
    Reflect.deleteProperty(globalThis, "betterJudgeMemory");
    Reflect.deleteProperty(globalThis, "sessionStorage");
    if (original !== undefined) {
      Object.defineProperty(globalThis, "sessionStorage", original);
    }
    vi.resetModules();
  }
});
