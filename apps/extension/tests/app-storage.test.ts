import { describe, expect, test, vi } from "vitest";

import { createAppWrites } from "../src/background/app-writes.ts";
import { openAppStorage, readSavedTheme } from "../src/storage/app-storage.ts";
import { createMemoryStorage } from "../src/storage/web-storage.ts";
import { createLocalArea } from "./support/fake-browser.ts";

const settle = async (): Promise<void> => {
  await new Promise((resolve) => {
    setTimeout(resolve);
  });
};

const createLocal = (initial: Record<string, unknown> = {}) => {
  const { local, saved, pauseEvents, resumeEvents } = createLocalArea(initial);
  const writes: PromiseWithResolvers<undefined>[] = [];
  const pause = async () => {
    const gate = Promise.withResolvers<undefined>();
    writes.push(gate);
    await gate.promise;
  };
  const api = { storage: { local: { ...local, get: vi.fn(local.get) } } };
  const echo = (key: string, newValue?: unknown): void => {
    local.onChanged.emit({ [key]: { newValue } });
  };
  const report = vi.fn<(failure: string | undefined) => void>();
  const background = vi.fn();
  const onChange = vi.fn();
  const onUnsaved = vi.fn<(isActive: boolean) => void>();
  const hasWritten = createAppWrites(
    {
      get: local.get,
      set: async (items) => {
        await pause();
        await local.set(items);
      },
      remove: async (key) => {
        await pause();
        await local.remove(key);
      },
    },
    background,
  );
  const open = async (onFailure = report, guard = onUnsaved) => {
    const writer = crypto.randomUUID();
    return await openAppStorage(api, {
      write: async (name, value, expected) => await hasWritten(name, value, { writer, expected }),
      report: onFailure,
      onChange,
      onUnsaved: guard,
    });
  };
  return {
    api,
    background,
    onChange,
    onUnsaved,
    echo,
    open,
    report,
    saved,
    writes,
    pauseEvents,
    resumeEvents,
  };
};

test.each([true, false])(
  "a second document waits for the upload (accepted: %s)",
  async (accepted) => {
    const { open, report, onUnsaved, saved, writes, pauseEvents, resumeEvents } = createLocal();
    const first = await open();
    const otherReport = vi.fn<(error: string | undefined) => void>();
    const otherGuard = vi.fn<(isActive: boolean) => void>();
    const other = await open(otherReport, otherGuard);
    const key = "bj:draft:1";
    pauseEvents();
    first.setItem(key, "first");
    first.setItem(key, "upload A");
    other.setItem(key, "other B");
    writes[0]?.resolve(undefined);
    await settle();
    if (accepted) {
      writes[1]?.resolve(undefined);
    } else {
      writes[1]?.reject(new Error("upload refused"));
    }
    await settle();
    expect(saved.get(`app:${key}`)).toBe(accepted ? "upload A" : "first");
    expect(writes).toHaveLength(3);
    writes[2]?.resolve(undefined);
    await settle();
    resumeEvents();
    await settle();
    expect(saved.get(`app:${key}`)).toBe("other B");
    expect(otherReport).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
    expect(otherGuard.mock.calls).toEqual([[true], [false]]);
    expect(onUnsaved.mock.calls).toEqual(accepted ? [[true], [false]] : [[true]]);
    expect(first.getItem(key)).toBe(accepted ? "other B" : "upload A");
  },
);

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
    api.storage.local.onChanged.addListener((changes) => {
      if (changes["app:draft"]?.newValue === "a") {
        void api.storage.local.set({ "app:draft": "other" });
      }
    });
    writes[0]?.resolve(undefined);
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

test.each([true, false])(
  "all current failures survive in either order (theme first: %s)",
  async (themeFirst) => {
    const { open, report, writes } = createLocal();
    const storage = await open();
    storage.setItem("bej-theme", "dark");
    storage.setItem("bj:local-compile:private", "source");
    const theme = () => {
      writes[0]?.reject(new Error("theme denied"));
    };
    const compile = () => {
      writes[1]?.reject(new Error("compile refused"));
    };
    const order = themeFirst ? [theme, compile] : [compile, theme];
    for (const fail of order) {
      fail();
      await settle();
    }
    const both = report.mock.lastCall?.[0];
    expect(both).toContain("theme storage.local.set: Error: theme denied");
    expect(both).toContain("local-compile storage.local.set: Error: compile refused");
    expect(both).not.toContain("private");
    storage.setItem("bj:local-compile:private", "edited");
    writes[2]?.resolve(undefined);
    await settle();
    expect(report).toHaveBeenLastCalledWith("theme storage.local.set: Error: theme denied");
  },
);

test("groups one cause across operations without hiding read failures", async () => {
  const { api, echo, open, report, writes } = createLocal();
  const storage = await open();
  api.storage.local.get.mockRejectedValueOnce(new Error("denied"));
  echo("app:bj:draft:1:tests");
  await settle();
  storage.removeItem("bj:local-compile:2");
  writes[0]?.reject(new Error("denied"));
  await settle();
  expect(report).toHaveBeenLastCalledWith(
    "tests storage.local.get, local-compile storage.local.remove: Error: denied",
  );
});

test("in-flight and refused edits guard the document until every draft and test is saved", async () => {
  const draft = "bj:draft:1";
  const { open, report, onUnsaved, writes } = createLocal();
  const storage = await open();
  const tests = "bj:draft:1:tests";
  storage.setItem(draft, "a");
  storage.setItem(tests, "b");
  expect(onUnsaved.mock.calls).toEqual([[true]]);
  writes[0]?.reject(new Error("quota"));
  writes[1]?.reject(new Error("quota"));
  await settle();
  expect(onUnsaved.mock.calls).toEqual([[true]]);
  expect(report).not.toHaveBeenCalled();
  storage.setItem(draft, "c");
  writes[2]?.resolve(undefined);
  await settle();
  expect(storage.getItem(tests)).toBe("b");
  expect(onUnsaved.mock.calls).toEqual([[true]]);
  storage.setItem(tests, "d");
  writes[3]?.resolve(undefined);
  await settle();
  expect(onUnsaved.mock.calls).toEqual([[true], [false]]);
});

test("notifies an open form about a change in another document only after refreshing its copy", async () => {
  const { open, saved, echo, onChange } = createLocal();
  const storage = await open();
  const key = "bj:question:1";
  saved.set(`app:${key}`, "pending");
  echo(`app:${key}`, "obsolete");
  await settle();
  expect(onChange).toHaveBeenCalledExactlyOnceWith(key);
  expect(storage.getItem(key)).toBe("pending");
  saved.delete(`app:${key}`);
  echo(`app:${key}`);
  await settle();
  expect(onChange).toHaveBeenCalledTimes(2);
  expect(storage.getItem(key)).toBeNull();
});

const finish = async (writes: PromiseWithResolvers<undefined>[]) => {
  await settle();
  for (const { resolve } of writes) {
    resolve(undefined);
  }
  await settle();
};

describe("conditional writes", () => {
  const key = "bj:question:1";
  test("only one of two documents with the same copy wins", async () => {
    const { open, saved, writes } = createLocal({ [`app:${key}`]: "draft" });
    const [first, other] = [await open(), await open()];
    const results = Promise.all([
      first.changeItem(key, "sent by A", { value: "draft" }),
      other.changeItem(key, "sent by B", { value: "draft" }),
    ]);
    await finish(writes);
    expect(await results).toEqual([true, false]);
    expect(saved.get(`app:${key}`)).toBe("sent by A");
    expect(other.getItem(key)).toBe("sent by A");
  });

  test("a stale copy cannot remove a newer value", async () => {
    const { open, saved, pauseEvents } = createLocal({ [`app:${key}`]: "old" });
    const storage = await open();
    pauseEvents();
    saved.set(`app:${key}`, "new");
    expect(await storage.changeItem(key, null, { value: "old" })).toBe(false);
    expect(saved.get(`app:${key}`)).toBe("new");
    expect(storage.getItem(key)).toBe("new");
  });

  test("an ordinary edit cannot remove the mark of a question that another document sends", async () => {
    const { open, saved, writes, pauseEvents } = createLocal({ [`app:${key}`]: '{"body":"a"}' });
    const [first, other] = [await open(), await open()];
    pauseEvents();
    const sending = '{"body":"a","unresolved":{"attempt":"1"}}';
    const reserved = first.changeItem(key, sending, { value: '{"body":"a"}' });
    const edited = other.changeItem(key, '{"body":"ab"}');
    await finish(writes);
    expect([await reserved, await edited]).toEqual([true, false]);
    expect(saved.get(`app:${key}`)).toBe(sending);
    expect(other.getItem(key)).toBe(sending);
  });

  test("a refused write rejects and leaves the shared copy", async () => {
    const { open, saved, writes } = createLocal({ [`app:${key}`]: "draft" });
    const storage = await open();
    const result = Promise.allSettled([storage.changeItem(key, "mark", { value: "draft" })]);
    await settle();
    writes[0]?.reject(new Error("quota"));
    expect(await result).toMatchObject([{ status: "rejected", reason: { message: "quota" } }]);
    expect(saved.get(`app:${key}`)).toBe("draft");
    expect(storage.getItem(key)).toBe("draft");
  });
});

test("a refused edit refreshes the question without announcing an external change", async () => {
  const { local, saved } = createLocalArea();
  const onChange = vi.fn();
  const onExternalChange = vi.fn();
  const key = "bj:question:1";
  const storage = await openAppStorage(
    { storage: { local } },
    {
      write: () => Promise.resolve(false),
      onChange,
      onExternalChange,
      report: vi.fn(),
      onUnsaved: vi.fn(),
    },
  );
  saved.set(`app:${key}`, "sending");
  expect(await storage.changeItem(key, "stale")).toBe(false);
  expect(storage.getItem(key)).toBe("sending");
  expect(onChange).toHaveBeenCalledExactlyOnceWith(key);
  expect(onExternalChange).not.toHaveBeenCalled();
  await local.remove(`app:${key}`);
  await settle();
  expect(onChange).toHaveBeenCalledTimes(2);
  expect(onExternalChange).toHaveBeenCalledExactlyOnceWith(key);
});
