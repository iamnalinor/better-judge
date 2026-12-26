import { describe, expect, test, vi } from "vitest";

import { type AppStorageApi, openAppStorage, readSavedTheme } from "../src/storage/app-storage.ts";
import { createOnce } from "../src/storage/once.ts";

const settle = async (): Promise<void> => {
  await new Promise((resolve) => {
    setTimeout(resolve);
  });
};

/** The storage of the extension, which reports a write when the test says so. */
const createLocal = (initial: Record<string, unknown> = {}) => {
  type Listener = Parameters<AppStorageApi["storage"]["local"]["onChanged"]["addListener"]>[0];
  const saved = new Map(Object.entries(initial));
  const listeners: Listener[] = [];
  const writes: PromiseWithResolvers<undefined>[] = [];
  const write = async (change: () => void): Promise<void> => {
    const { promise, resolve, reject } = Promise.withResolvers<undefined>();
    writes.push({ promise, resolve, reject });
    change();
    await promise;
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
      await write(() => saved.delete(key));
    },
    set: async (items: Record<string, unknown>) => {
      await write(() => {
        for (const [key, value] of Object.entries(items)) {
          saved.set(key, value);
        }
      });
    },
  };
  const change = (key: string, newValue?: unknown): void => {
    for (const listener of listeners) {
      listener({ [key]: { newValue } });
    }
  };
  return { api: { storage: { local } }, change, saved, writes };
};

describe("storage of the app", () => {
  test("keeps its data next to the settings of the extension and brings it back", async () => {
    const { api, saved } = createLocal({ "auto-open": {} });
    const storage = await openAppStorage(api);
    expect(storage.getItem("auto-open")).toBeNull();
    storage.setItem("draft", "print(1)");
    storage.setItem("gone", "1");
    storage.removeItem("gone");
    expect(Object.fromEntries(saved)).toEqual({ "auto-open": {}, "app:draft": "print(1)" });
    const reopened = await openAppStorage(api);
    expect([reopened.getItem("draft"), reopened.getItem("gone")]).toEqual(["print(1)", null]);
  });

  test("follows other tabs, but an echo of an old write does not undo a new one", async () => {
    const { api, change, writes } = createLocal();
    const storage = await openAppStorage(api);
    change("app:draft", "from another tab");
    expect(storage.getItem("draft")).toBe("from another tab");
    storage.setItem("draft", "a");
    storage.setItem("draft", "ab");
    writes[0]?.resolve(undefined);
    await settle();
    change("app:draft", "a");
    expect(storage.getItem("draft")).toBe("ab");
    writes[1]?.resolve(undefined);
    await settle();
    change("app:draft");
    expect(storage.getItem("draft")).toBeNull();
  });

  test("goes on in memory when the browser fails to read or to save", async () => {
    const { api, writes } = createLocal({ "app:draft": "x" });
    api.storage.local.get.mockRejectedValueOnce(new Error("broken"));
    const storage = await openAppStorage(api);
    expect(storage.getItem("draft")).toBeNull();
    storage.setItem("draft", "y");
    writes[0]?.reject(new Error("full"));
    await settle();
    expect(storage.getItem("draft")).toBe("y");
  });

  test("tells the other pages of the extension the theme", async () => {
    const { api } = createLocal();
    expect(await readSavedTheme(api)).toBeUndefined();
    const storage = await openAppStorage(api);
    storage.setItem("bej-theme", "dark");
    expect(await readSavedTheme(api)).toBe("dark");
  });
});

test("a value is given once", () => {
  const take = createOnce({ login: "student" });
  expect([take(), take()]).toEqual([{ login: "student" }, undefined]);
  expect(createOnce()()).toBeUndefined();
});
