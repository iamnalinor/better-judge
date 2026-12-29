import { expect, it, vi } from "vitest";

import { hasQuestionOwner } from "../src/background/question-owner.ts";

const makeStorage = () => {
  const values = new Map<string, unknown>();
  return {
    values,
    session: {
      get: () => Promise.resolve(Object.fromEntries(values)),
      set: (items: Record<string, unknown>) => {
        for (const [key, value] of Object.entries(items)) {
          values.set(key, value);
        }
        return Promise.resolve();
      },
      remove: (key: string) => {
        values.delete(key);
        return Promise.resolve();
      },
    },
  };
};

it("verifies a live document across worker restarts and releases navigated or closed tabs", async () => {
  const { session, values } = makeStorage();
  const query = vi.fn().mockResolvedValue([
    { id: 1, url: "https://judge.example/cgi-bin/new-client" },
    { id: 2, url: "https://judge.example/cgi-bin/new-client" },
  ]);
  const sendMessage = vi.fn().mockResolvedValue(true);
  const runtimeSend = vi.fn().mockResolvedValue(true);
  const api = {
    runtime: {
      getURL: (path: string) => `chrome-extension://ext${path}`,
      sendMessage: runtimeSend,
    },
    storage: { session },
    tabs: { query, sendMessage },
  };
  const hasOwner = async (id: number, operation: "check" | "claim" | "release", writer = "doc-1") =>
    await hasQuestionOwner(api, { attempt: "one", operation, writer }, id);

  expect(await hasOwner(1, "claim", "doc-1")).toBe(true);
  expect(await hasOwner(2, "release", "doc-2")).toBe(false);
  expect(await hasOwner(1, "release", "doc-reloaded")).toBe(false);
  expect(await hasOwner(2, "check", "doc-2")).toBe(true);
  expect(runtimeSend).toHaveBeenCalledWith({
    type: "is-attempt-live",
    attempt: "one",
    writer: "doc-1",
  });

  // Tab queries failing still propagate as errors so the caller treats state as unknown.
  query.mockRejectedValueOnce(new Error("denied"));
  await expect(hasOwner(2, "check", "doc-2")).rejects.toThrow("denied");

  // Same tab ID navigated away or reloaded: the original writer stops answering.
  query.mockResolvedValue([
    { id: 1, url: "https://other.example/page" },
    { id: 2, url: "https://judge.example/cgi-bin/new-client" },
  ]);
  runtimeSend.mockResolvedValueOnce(undefined);
  expect(await hasOwner(2, "check", "doc-2")).toBe(false);
  expect(values.size).toBe(0);

  // Re-claim and verify closed tab releases the claim.
  expect(await hasOwner(1, "claim", "doc-1")).toBe(true);
  query.mockResolvedValue([{ id: 2, url: "https://judge.example/cgi-bin/new-client" }]);
  expect(await hasOwner(2, "check", "doc-2")).toBe(false);
  expect(values.size).toBe(0);

  // Explicit release by matching tab and writer clears the claim.
  expect(await hasOwner(1, "claim", "doc-1")).toBe(true);
  expect(await hasOwner(1, "release", "doc-1")).toBe(true);
  expect(values.size).toBe(0);
});

it("pings Firefox embedded documents via tabs.sendMessage", async () => {
  const { session } = makeStorage();
  const tabsSend = vi.fn().mockResolvedValue(true);
  const runtimeSend = vi.fn().mockResolvedValue(false);
  const api = {
    runtime: {
      getURL: (path: string) => `moz-extension://ext${path}`,
      sendMessage: runtimeSend,
    },
    storage: { session },
    tabs: {
      query: vi
        .fn()
        .mockResolvedValue([{ id: 7, url: "https://judge.example/cgi-bin/new-client" }]),
      sendMessage: tabsSend,
    },
  };
  await hasQuestionOwner(api, { attempt: "ff", operation: "claim", writer: "doc-ff" }, 7);
  expect(
    await hasQuestionOwner(api, { attempt: "ff", operation: "check", writer: "other" }, 8),
  ).toBe(true);
  expect(tabsSend).toHaveBeenCalledWith(7, {
    type: "is-attempt-live",
    attempt: "ff",
    writer: "doc-ff",
  });
  expect(runtimeSend).not.toHaveBeenCalled();

  tabsSend.mockRejectedValueOnce(new Error("Could not establish connection"));
  expect(
    await hasQuestionOwner(api, { attempt: "ff", operation: "check", writer: "other" }, 8),
  ).toBe(false);
});
