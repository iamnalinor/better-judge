import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { createConnections } from "../src/background/connections.ts";
import { updateIconRules } from "../src/background/contest-icon.ts";
import { startBackground } from "../src/background/start-background.ts";
import { saveIntent } from "../src/storage/connection-intent.ts";
import { address, intent, PATTERN, send, settle, start, TAB } from "./support/background.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const replacedTabs = ({ injected }: ReturnType<typeof start>) =>
  injected.filter(({ script }) => script === "replace").map(({ tabId }) => tabId);
const finish = (requestId: string) => ({ type: "finish-connection", requestId });
const grant = async ({ api, origins }: ReturnType<typeof start>) => {
  origins.add(PATTERN);
  api.permissions.onAdded.emit({ origins: [PATTERN] });
  await settle();
};

test("a refusal only cancels its own window, even if the second popup closes", async () => {
  const state = start();
  state.tabs.push(TAB, { ...TAB, id: 8 });
  const first = await saveIntent(state.api, intent);
  await saveIntent(state.api, { ...intent, tabId: 8 });
  await state.api.storage.session.remove(first);
  await grant(state);
  expect(replacedTabs(state)).toEqual([8]);
  expect([...state.session.values()]).toEqual([{ done: true, expiresAt: Date.now() + 120_000 }]);
});

test("the grant can precede the write without a popup to finish the request", async () => {
  const state = start();
  state.tabs.push(TAB);
  await grant(state);
  await saveIntent(state.api, intent);
  await settle();
  expect(replacedTabs(state)).toEqual([TAB.id]);
});

test("only identical retries share a result in the same tab", async () => {
  const state = start();
  const { api, tabs } = state;
  tabs.push(TAB);
  const first = await saveIntent(api, intent);
  const retry = await saveIntent(api, intent);
  const stale = await saveIntent(api, { ...intent, documentId: "previous" });
  await grant(state);
  expect(await send(api, finish(first))).toEqual([[true]]);
  expect(await send(api, finish(retry))).toEqual([[true]]);
  expect(await send(api, finish(stale))).toMatchObject([
    [{ error: "finish-connection: Error: The inspected contest is no longer open" }],
  ]);
  expect(replacedTabs(state)).toEqual([TAB.id]);
});

test.each([
  { name: "contest", address: { ...address, contestId: "8" } },
  {
    name: "entry point",
    address: { ...address, instance: { ...address.instance, entryPath: "/other/new-client" } },
  },
  { name: "document", address, documentId: "old" },
])(
  "checks the $name again after permission is granted",
  async ({ address: expected, documentId }) => {
    const state = start();
    state.tabs.push(TAB);
    await saveIntent(state.api, {
      address: expected,
      token: "doc",
      tabId: TAB.id,
      ...(documentId !== undefined && { documentId }),
    });
    await grant(state);
    expect(replacedTabs(state)).toEqual([]);
    expect(state.local.has("auto-open")).toBe(false);
    expect([...state.session.keys()].filter((key) => !key.startsWith("startup-error:"))).toEqual(
      [],
    );
  },
);

test.each(["closed", "other origin"])(
  "a tab that changed (%s) cannot cancel another window",
  async (change) => {
    const state = start();
    const { api, tabs } = state;
    tabs.push({ ...TAB, id: 8 });
    if (change === "closed") {
      const get = api.tabs.get;
      vi.spyOn(api.tabs, "get").mockImplementation(async (id) => {
        if (id === TAB.id) {
          throw new Error("Tab closed");
        }
        return await get(id);
      });
    } else {
      tabs.push({ ...TAB, url: "https://other.example/" });
    }
    const first = await saveIntent(api, intent);
    const second = await saveIntent(api, { ...intent, tabId: 8 });
    await grant(state);
    expect(await send(api, finish(first))).not.toEqual([[true]]);
    expect(await send(api, finish(second))).toEqual([[true]]);
    expect(replacedTabs(state)).toEqual([8]);
  },
);

test("reports a script error next to a successful injection only once", async () => {
  const { api, injected, tabs, takeFailure } = start([PATTERN]);
  tabs.push(TAB, { ...TAB, id: 2 });
  vi.mocked(api.scripting.executeScript).mockResolvedValueOnce([
    { error: { message: "Banner failed" } },
  ]);
  api.runtime.onStartup.emit();
  await settle();
  expect(injected).toEqual([{ tabId: 2, script: "/page.js" }]);
  expect(await takeFailure()).toEqual({ error: "Error: Banner failed" });
  expect(await takeFailure()).toBe(true);
});

test("declarative icon rules report lastError inside their callback", async () => {
  const runtime: { lastError?: { message: string } } = {};
  const result = updateIconRules(runtime, (done) => {
    runtime.lastError = { message: "Duplicate rule" };
    done();
    delete runtime.lastError;
  });
  await expect(result).rejects.toThrow("Duplicate rule");
});

test("never checks access for an insecure tab or a stored insecure address", async () => {
  const { api, tabs, session } = start();
  const hasAccess = vi.spyOn(api.permissions, "contains");
  tabs.push({ id: 1, url: TAB.url.replace("https:", "http:") });
  const instance = { ...address.instance, origin: "http://judge.example" };
  await saveIntent(api, { address: { instance }, tabId: 1, token: "doc" });
  api.runtime.onStartup.emit();
  await settle();
  for (const [query] of hasAccess.mock.calls) {
    expect(query.origins).toEqual(["https://*/*"]);
  }
  expect(session.size).toBe(0);
});

test("an identical reload without documentId cannot receive an old request", async () => {
  const state = start();
  state.tabs.push(TAB);
  await saveIntent(state.api, { ...intent, token: "old" });
  await grant(state);
  expect(replacedTabs(state)).toEqual([]);
});

test("injection targets the inspected document", async () => {
  const state = start();
  state.tabs.push(TAB);
  await saveIntent(state.api, { ...intent, documentId: "first" });
  await grant(state);
  expect(state.api.scripting.executeScript).toHaveBeenCalledWith({
    files: ["/page.js"],
    target: { tabId: TAB.id, documentIds: ["first"] },
  });
});

test("a later grant does not revive the declined popup in another tab", async () => {
  const state = start();
  state.tabs.push(TAB);
  await saveIntent(state.api, intent);
  await settle();
  vi.advanceTimersByTime(500);
  state.tabs.push({ ...TAB, id: 8 });
  await saveIntent(state.api, { ...intent, tabId: 8 });
  await grant(state);
  expect(replacedTabs(state)).toEqual([8]);
});

test("a grant outside the requesting tab cannot confirm a closed popup", async () => {
  const state = start();
  state.tabs.push(TAB);
  await saveIntent(state.api, intent);
  await settle();
  state.tabs.push({ id: 9, url: "about:preferences" });
  await grant(state);
  expect(replacedTabs(state)).toEqual([]);
});

test("a slow detection neither blocks another tab and settings nor delivers after expiry", async () => {
  const state = start();
  state.tabs.push(TAB);
  const { api } = state;
  const stalled = Promise.withResolvers<{ documentId: string; result: unknown }[]>();
  const execute = vi.mocked(api.scripting.executeScript);
  const original = execute.getMockImplementation();
  execute.mockImplementation(async (request) => {
    return request.target.tabId === TAB.id && request.files?.[0] === "/detect.js"
      ? await stalled.promise
      : ((await original?.(request)) ?? []);
  });
  await saveIntent(api, intent);
  await grant(state);
  expect(execute).toHaveBeenCalledWith({ files: ["/detect.js"], target: { tabId: TAB.id } });
  state.tabs.push({ ...TAB, id: 8 });
  const second = await saveIntent(api, { ...intent, tabId: 8 });
  expect(await send(api, finish(second))).toEqual([[true]]);
  expect(
    await send(api, { type: "setting", pattern: PATTERN, key: "auto-open", isOn: false }),
  ).toEqual([[true]]);
  await vi.advanceTimersByTimeAsync(120_000);
  stalled.resolve([
    {
      documentId: "first",
      result: {
        kind: "contest",
        name: "",
        token: "doc",
        search: "?server=https://judge.example/cgi-bin/new-client&contest=7",
      },
    },
  ]);
  await settle();
  expect(replacedTabs(state)).toEqual([8]);
});

test("a fresh worker acknowledges an earlier delivery without reopening the tab", async () => {
  const state = start();
  state.tabs.push(TAB);
  const key = await saveIntent(state.api, intent);
  await grant(state);
  await createConnections(state.api)(key);
  expect(replacedTabs(state)).toEqual([TAB.id]);
});

test("cancelling while detection is pending prevents delivery", async () => {
  const state = start();
  state.tabs.push(TAB);
  const pending = Promise.withResolvers<{ documentId: string; result: unknown }[]>();
  const key = await saveIntent(state.api, intent);
  await settle();
  const execute = vi.mocked(state.api.scripting.executeScript);
  const original = execute.getMockImplementation();
  execute.mockImplementation(async (request) =>
    request.files?.[0] === "/detect.js"
      ? await pending.promise
      : ((await original?.(request)) ?? []),
  );
  await grant(state);
  await state.api.storage.session.remove(key);
  pending.resolve([
    {
      documentId: "first",
      result: {
        kind: "contest",
        name: "",
        token: "doc",
        search: "?server=https://judge.example/cgi-bin/new-client&contest=7",
      },
    },
  ]);
  await settle();
  expect(replacedTabs(state)).toEqual([]);
});

test("the browser delivers replacements only to a document with a listener", async () => {
  const { api } = start([PATTERN]);
  const send = async (documentId: string) =>
    await api.tabs.sendMessage(TAB.id, { type: "replace" }, { documentId });
  await expect(send("first")).rejects.toThrow();
  await api.scripting.executeScript({
    files: ["/page.js"],
    target: { tabId: TAB.id, documentIds: ["first"] },
  });
  await expect(send("other")).rejects.toThrow();
  await expect(send("first")).resolves.toBe(true);
});

test.each([true, false])(
  "waking a worker resumes only an acknowledged grant (started %s)",
  async (isStarted) => {
    const state = start();
    state.tabs.push(TAB);
    await saveIntent(state.api, intent);
    await settle();
    if (isStarted) {
      vi.spyOn(state.api.tabs, "get").mockReturnValueOnce(new Promise(() => undefined));
      await grant(state);
      state.tabs.push({ id: 9, url: "about:blank" });
    } else {
      state.origins.add(PATTERN);
    }
    startBackground(state.api);
    await settle();
    expect(replacedTabs(state)).toEqual(isStarted ? [TAB.id] : []);
  },
);

test("an unrelated grant cannot confirm a stale request", async () => {
  const state = start();
  state.tabs.push(TAB);
  await saveIntent(state.api, intent);
  await settle();
  state.origins.add(PATTERN);
  state.api.permissions.onAdded.emit({ origins: ["https://elsewhere.test/*"] });
  await settle();
  expect(replacedTabs(state)).toEqual([]);
});

test("the delivery deadline includes saving the approval", async () => {
  const state = start();
  state.tabs.push(TAB);
  const key = await saveIntent(state.api, intent);
  await settle();
  const waiting = Promise.withResolvers<undefined>();
  vi.spyOn(state.api.storage.session, "set").mockReturnValueOnce(waiting.promise);
  await grant(state);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(state.session.has(key)).toBe(false);
  waiting.resolve(undefined);
  await settle();
  expect(replacedTabs(state)).toEqual([]);
});
