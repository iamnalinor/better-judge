import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { startBackground } from "../src/background/start-background.ts";
import { saveIntent } from "../src/storage/connection-intent.ts";
import { intent, PATTERN, send, settle, start, TAB } from "./support/background.ts";
import { createFakeBrowser } from "./support/fake-browser.ts";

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

test("first sign-ins share the settings queue and cannot reverse an explicit choice", async () => {
  const other = "https://other.example/*";
  const { api, local, origins } = start([PATTERN, other]);
  const signIn = async (pattern: string) =>
    await send(api, { type: "first-sign-in", pattern }, { url: api.runtime.getURL("/app.html") });
  const switchOff = async () =>
    await send(api, { type: "setting", key: "auto-open", pattern: PATTERN, isOn: false });
  await Promise.all([signIn(PATTERN), signIn(other)]);
  expect(local.get("auto-open")).toEqual({ [PATTERN]: true, [other]: true });
  local.clear();
  await Promise.all([switchOff(), signIn(PATTERN), signIn(other)]);
  expect(local.get("auto-open")).toEqual({ [PATTERN]: false, [other]: true });
  origins.delete(other);
  api.permissions.onRemoved.emit({ origins: [other] });
  expect(await signIn(other)).toEqual([
    [{ error: expect.stringContaining("permissions") as unknown }],
  ]);
  expect(local.get("auto-open")).toEqual({ [PATTERN]: false });
});

test("a failed first sign-in preference write gets an explicit reply", async () => {
  const { api } = start([PATTERN]);
  vi.spyOn(api.storage.local, "set").mockRejectedValueOnce(new Error("quota"));
  const message = { type: "first-sign-in", pattern: PATTERN };
  expect(await send(api, message)).toBe("ignored");
  expect(await send(api, message, { url: api.runtime.getURL("/app.html") })).toEqual([
    [{ error: "Error: quota" }],
  ]);
});

test("app writes are namespaced and failures survive the originating frame", async () => {
  const { api, local, takeFailure } = start();
  const app = { url: api.runtime.getURL("/app.html") };
  const message = { type: "app-write", writer: "a", name: "auto-open", value: "private draft" };
  expect(await send(api, message)).toBe("ignored");
  expect(await send(api, message, app)).toEqual([[true]]);
  expect(local.get("app:auto-open")).toBe("private draft");
  expect(local.has("auto-open")).toBe(false);
  vi.spyOn(api.storage.local, "remove").mockRejectedValueOnce(new Error("quota"));
  const remove = { ...message, value: null };
  expect(await send(api, remove, app)).toEqual([[{ error: "Error: quota" }]]);
  expect(await takeFailure()).toEqual({ error: "app storage.local.remove: Error: quota" });
  expect(await send(api, remove, app)).toEqual([[true]]);
  expect(local.has("app:auto-open")).toBe(false);
});

test("a return waits only for accepted writes from the requested tab, including a delayed failure", async () => {
  const { api } = start();
  const pending = Promise.withResolvers<undefined>();
  vi.spyOn(api.storage.local, "set").mockReturnValueOnce(pending.promise);
  const app = { url: api.runtime.getURL("/app.html"), tab: TAB, frameId: 2 };
  const save = await send(
    api,
    { type: "app-write", writer: "a", name: "draft", value: "private" },
    app,
  );
  expect(save).toEqual([]);
  const flush = { type: "flush-app", tabId: TAB.id };
  expect(await send(api, { ...flush, tabId: 8 })).toEqual([[true]]);
  const reply = await send(api, flush);
  expect(reply).toEqual([]);
  pending.reject(new Error("quota"));
  await settle();
  expect(reply).toEqual([[true]]);
  expect(save).toEqual([[{ error: expect.stringContaining("quota") as unknown }]]);
});

test("only the same writer can clear a popup failure by saving the key", async () => {
  const { api, takeFailure } = start();
  const app = { url: api.runtime.getURL("/app.html") };
  const message = { type: "app-write", name: "bej-theme", value: "code", writer: "a" };
  const set = vi.spyOn(api.storage.local, "set");
  for (const writer of ["b", "a"]) {
    set.mockRejectedValueOnce(new Error("quota"));
    await send(api, message, app);
    await send(api, { ...message, writer }, app);
    expect(await takeFailure()).toEqual(
      writer === "a" ? true : { error: "theme storage.local.set: Error: quota" },
    );
  }
});

test("refused drafts have no technical popup", async () => {
  const { api, takeFailure } = start();
  vi.spyOn(api.storage.local, "set").mockRejectedValueOnce(new Error("quota"));
  const app = { url: api.runtime.getURL("/app.html") };
  const message = { type: "app-write", name: "bj:draft:1", value: "code", writer: "a" };
  expect(await send(api, message, app)).toEqual([[{ error: "Error: quota" }]]);
  expect(await takeFailure()).toBe(true);
});

test("broad access covers a concrete sign-in and is rechecked for the sending page", async () => {
  const { api, local } = start(["https://*/*"]);
  const hasPermission = vi.spyOn(api.permissions, "contains").mockResolvedValue(true);
  const app = { url: api.runtime.getURL("/app.html") };
  expect(await send(api, { type: "first-sign-in", pattern: PATTERN }, app)).toEqual([[true]]);
  expect(local.get("auto-open")).toEqual({ [PATTERN]: true });
  const page = { url: TAB.url, tab: { id: TAB.id }, frameId: 0 };
  expect(await send(api, "check-page-access", page)).toEqual([[true]]);
  hasPermission.mockResolvedValue(false);
  expect(await send(api, "check-page-access", page)).toEqual([[false]]);
  expect(hasPermission).toHaveBeenLastCalledWith({ origins: [PATTERN] });
});

test("only the popup can query the saved state of a live writer after the background wakes", async () => {
  const { api } = start();
  const ask = vi.spyOn(api.runtime, "sendMessage").mockResolvedValueOnce(false);
  const message = { type: "flush-app", tabId: TAB.id, writer: "document" };
  expect(await send(api, message, { url: api.runtime.getURL("/app.html") })).toBe("ignored");
  expect(await send(api, message)).toEqual([[false]]);
  expect(ask).toHaveBeenCalledExactlyOnceWith({ type: "is-saved", writer: "document" });
  expect(await send(api, message)).toEqual([[true]]);
  ask.mockResolvedValueOnce(undefined);
  expect(await send(api, message)).toEqual([
    [{ error: expect.stringContaining("could not answer") as unknown }],
  ]);
});

test("Firefox asks the embedded writer in the judge tab for both saved and refused edits", async () => {
  const { api } = createFakeBrowser();
  api.runtime.getURL = (path) => `moz-extension://test${path}`;
  startBackground(api);
  const popup = { url: api.runtime.getURL("/popup.html") };
  const ask = vi.spyOn(api.tabs, "sendMessage");
  const request = { type: "flush-app", tabId: TAB.id, writer: "document" };
  for (const isSaved of [false, true]) {
    ask.mockResolvedValueOnce(isSaved);
    expect(await send(api, request, popup)).toEqual([[isSaved]]);
    expect(ask).toHaveBeenLastCalledWith(TAB.id, { type: "is-saved", writer: "document" });
  }
});

test("a stalled save has a deadline but must not bypass an existing guard", async () => {
  const { api } = start();
  const ask = vi.spyOn(api.runtime, "sendMessage").mockResolvedValueOnce(false);
  const pending = Promise.withResolvers<undefined>();
  vi.spyOn(api.storage.local, "set").mockReturnValueOnce(pending.promise);
  const app = { url: api.runtime.getURL("/app.html"), tab: TAB, frameId: 2 };
  await send(api, { type: "app-write", writer: "a", name: "bj:draft:1", value: "private" }, app);
  const result = await send(api, { type: "flush-app", tabId: TAB.id, writer: "a" });
  await vi.advanceTimersByTimeAsync(500);
  expect(ask).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1500);
  expect(result).toEqual([[false]]);
  pending.resolve(undefined);
  await settle();
});

test("failed registration cannot block revocation and neither write channel can recreate a revoked account", async () => {
  const { api, origins, local } = start([PATTERN]);
  const name = 'bj:account:["https://judge.example","/cgi-bin/new-client"]';
  local.set(`app:${name}`, { iv: [], data: [] });
  vi.spyOn(api.scripting, "getRegisteredContentScripts").mockRejectedValue(new Error("broken"));
  origins.clear();
  api.permissions.onRemoved.emit({ origins: [PATTERN] });
  await settle();
  const app = {
    url: api.runtime.getURL("/app.html?server=https://judge.example/cgi-bin/new-client"),
  };
  expect(await send(api, { type: "account-write", previous: null, value: "private" }, app)).toEqual(
    [[{ ok: false, reason: "denied" }]],
  );
  expect(await send(api, { type: "account-read" }, { url: TAB.url })).toBe("ignored");
  expect(await send(api, { type: "app-write", writer: "a", name, value: "private" }, app)).toEqual([
    [{ error: expect.any(String) as unknown }],
  ]);
  expect(local.has(`app:${name}`)).toBe(false);
});

test("malformed account keys are pruned without blocking revocation of valid server sessions", async () => {
  const { api, origins, local } = start([PATTERN]);
  const brokenKey = 'app:bj:account:["file:///tmp","/new-client"]';
  const revokedKey = 'app:bj:account:["https://judge.example","/cgi-bin/new-client"]';
  local.set(brokenKey, { iv: [], data: [] });
  local.set(revokedKey, { iv: [], data: [] });
  origins.clear();
  api.permissions.onRemoved.emit({ origins: [PATTERN] });
  await settle();
  expect(local.has(brokenKey)).toBe(false);
  expect(local.has(revokedKey)).toBe(false);
});

test("broad permission grant records co-granted localhost immediately and completes pending HTTPS intents", async () => {
  const host = "http://localhost/*";
  const { api, injected, local, origins, scripts, tabs } = start([]);
  tabs.push(TAB);
  await settle();
  await saveIntent(api, intent);
  origins.add("https://*/*");
  origins.add(host);
  api.permissions.onAdded.emit({ origins: ["https://*/*", host] });
  await settle();
  expect(local.get("all-sites-origins")).toEqual([host, "https://*/*"]);
  const matches = [...scripts.values()].flatMap((script) => script.matches);
  expect(matches).not.toContain(host);
  expect(matches).toContain("http://localhost/new-client");
  expect(injected.some(({ script }) => script === "replace")).toBe(true);
});

test("first sign-in enables site auto-open in offer mode too unless explicitly disabled", async () => {
  const { api, local } = start(["https://*/*"]);
  vi.spyOn(api.permissions, "contains").mockResolvedValue(true);
  await send(
    api,
    { type: "access-mode", mode: "offer", addedOrigins: ["https://*/*"] },
    { url: api.runtime.getURL("/welcome.html") },
  );
  const app = { url: api.runtime.getURL("/app.html") };
  expect(await send(api, { type: "first-sign-in", pattern: PATTERN }, app)).toEqual([[true]]);
  expect(local.get("auto-open")).toEqual({ [PATTERN]: true });
});

test.each([true, false])(
  "partial removal preserves only pre-existing localhost grants (individual: %s)",
  async (individual) => {
    const host = "http://localhost/*";
    const { api, local, origins, scripts } = start([host]);
    local.set("access-mode", "auto");
    local.set("all-sites-origins", individual ? ["https://*/*"] : ["https://*/*", host]);
    api.permissions.onRemoved.emit({ origins: ["https://*/*"] });
    await settle();
    expect(origins.has(host)).toBe(individual);
    expect(local.get("all-sites-origins")).toEqual([]);
    expect([...scripts.values()].flatMap((script) => script.matches)).toEqual(
      individual ? [host] : [],
    );
  },
);

test("question claims and conditional writes are restricted to the app and cannot change accounts", async () => {
  const { api, local, session } = start([PATTERN]);
  const app = { url: api.runtime.getURL("/app.html"), tab: TAB };
  const claim = { type: "question-owner", operation: "claim", attempt: "random", writer: "a" };
  expect(await send(api, claim, { url: TAB.url, tab: TAB })).toBe("ignored");
  expect(await send(api, claim, app)).toEqual([[true]]);
  expect(session.get("question-owner:random")).toEqual({ tabId: TAB.id, writer: "a" });
  const write = {
    type: "app-write",
    name: "bj:question:1",
    value: "draft",
    writer: "a",
    expected: { value: null },
  };
  expect(await send(api, write, app)).toEqual([[true]]);
  expect(await send(api, { ...write, value: "stale" }, app)).toEqual([[false]]);
  expect(local.get("app:bj:question:1")).toBe("draft");
  const name = 'bj:account:["https://judge.example","/cgi-bin/new-client"]';
  expect(await send(api, { ...write, name }, app)).toEqual([
    [{ error: expect.any(String) as unknown }],
  ]);
  expect(local.has(`app:${name}`)).toBe(false);
  expect(await send(api, { ...claim, operation: "release" }, app)).toEqual([[true]]);
  expect(session.has("question-owner:random")).toBe(false);
});
