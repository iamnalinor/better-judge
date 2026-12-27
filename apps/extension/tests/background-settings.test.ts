import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { PATTERN, TAB, intent, send, settle, start } from "./support/background.ts";

import { saveIntent } from "../src/storage/connection-intent.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test("serializes settings for different sites and reports failures", async () => {
  const other = "https://other.example/*";
  const { api, local } = start([PATTERN, other]);
  const change = async (pattern: string) =>
    await send(api, { type: "setting", pattern, key: "auto-open", isOn: true });
  await Promise.all([change(PATTERN), change(other)]);
  expect(local.get("auto-open")).toEqual({ [PATTERN]: true, [other]: true });
  vi.spyOn(api.storage.local, "set").mockRejectedValueOnce(new Error("quota"));
  expect(await change(other)).toEqual([[{ error: "setting: Error: quota" }]]);
});

test("a previous popup cannot clear another pending connection", async () => {
  const { api, session } = start();
  const first = await saveIntent(api, intent);
  const next = await saveIntent(api, { ...intent, tabId: 5 });
  await api.storage.session.remove(first);
  expect(session.has(first)).toBe(false);
  expect(session.get(next)).toMatchObject({ tabId: 5 });
});

test("a stalled tab on install does not block setting changes", async () => {
  const { api, tabs } = start([PATTERN]);
  tabs.push(TAB);
  const pending = Promise.withResolvers<never[]>();
  vi.spyOn(api.scripting, "executeScript").mockReturnValueOnce(pending.promise);
  api.runtime.onInstalled.emit();
  const reply = await send(api, {
    type: "setting",
    pattern: PATTERN,
    key: "auto-open",
    isOn: false,
  });
  pending.resolve([]);
  await settle();
  expect(reply).toEqual([[true]]);
});
