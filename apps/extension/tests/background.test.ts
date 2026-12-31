import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { PAGE_SCRIPT_ID } from "../src/background/page-scripts.ts";
import { appSearch } from "../src/domain/app-address.ts";
import { setAutoOpen } from "../src/domain/auto-open.ts";
import { setBannerHidden } from "../src/domain/hidden-banners.ts";
import { INTENT_TTL_MS, saveIntent } from "../src/storage/connection-intent.ts";
import { address, intent, PATTERN, send, settle, start, TAB } from "./support/background.ts";
import { EXTENSION_URL } from "./support/fake-browser.ts";

const replaced = [{ tabId: TAB.id, script: "replace" }];

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test("attaches every listener in the first turn, so events can wake the background", () => {
  const { api } = start();
  for (const event of [
    api.permissions.onAdded,
    api.permissions.onRemoved,
    api.runtime.onInstalled,
    api.runtime.onMessage,
    api.runtime.onStartup,
    api.storage.local.onChanged,
    api.storage.session.onChanged,
  ]) {
    expect(event.listeners).toHaveLength(1);
  }
});

describe("banner registration", () => {
  test("repeated events register the script once", async () => {
    const { api, calls, takeFailure, scripts } = start();
    api.runtime.onInstalled.emit();
    api.runtime.onStartup.emit();
    api.runtime.onStartup.emit();
    await settle();
    expect(calls).toEqual(["register"]);
    expect(scripts.get(PAGE_SCRIPT_ID)?.matches).toEqual(["https://contest.solutions/*"]);
    expect(await takeFailure()).toBe(true);
  });

  test("follows granted and revoked hosts and disappears with the last one", async () => {
    const { api, origins, scripts } = start();
    api.runtime.onInstalled.emit();
    origins.add(PATTERN);
    api.permissions.onAdded.emit({ origins: [PATTERN] });
    await settle();
    expect(scripts.get(PAGE_SCRIPT_ID)?.matches).toEqual(["https://contest.solutions/*", PATTERN]);
    origins.delete(PATTERN);
    api.permissions.onRemoved.emit({ origins: [PATTERN] });
    await settle();
    expect(scripts.get(PAGE_SCRIPT_ID)?.matches).toEqual(["https://contest.solutions/*"]);
    origins.clear();
    api.permissions.onRemoved.emit({ origins: [PATTERN] });
    api.permissions.onRemoved.emit({ origins: [PATTERN] });
    await settle();
    expect(scripts.size).toBe(0);
  });

  test("a failed step does not stop the next one", async () => {
    const { api, takeFailure, scripts } = start();
    vi.spyOn(api.permissions, "getAll").mockRejectedValueOnce(new Error("busy"));
    api.runtime.onInstalled.emit();
    api.runtime.onStartup.emit();
    await settle();
    expect(await takeFailure()).toEqual({ error: "Error: busy" });
    expect(await takeFailure()).toBe(true);
    expect(scripts.size).toBe(1);
  });
});

describe("open tabs", () => {
  const client = "https://judge.example/cgi-bin/new-client?contest_id=1";
  test("get the banner without a reload when the extension is installed", async () => {
    const { api, injected, takeFailure, tabs } = start([PATTERN]);
    tabs.push(
      { id: 1, url: client },
      { id: 2, url: "https://judge.example/news" },
      { id: 3 },
      { id: 4, url: client, discarded: true },
    );
    vi.spyOn(api.scripting, "executeScript").mockRejectedValueOnce(new Error("closed"));
    api.runtime.onInstalled.emit();
    await settle();
    expect(injected).toEqual([]);
    expect(await takeFailure()).toEqual({ error: "Error: closed" });
    api.permissions.onAdded.emit({ origins: [PATTERN] });
    await settle();
    expect(injected).toEqual([{ tabId: 1, script: "/page.js" }]);
    expect(await takeFailure()).toBe(true);
  });

  test("preferences and unrelated writes do not reinject page scripts", async () => {
    const { api, injected, tabs } = start([PATTERN]);
    tabs.push({ id: 1, url: client });
    await setBannerHidden(api, PATTERN, true);
    await setAutoOpen(api, PATTERN, true);
    await api.storage.local.set({ draft: "abc" });
    await settle();
    expect(injected).toEqual([]);
  });

  test("lose the banner with the access, even while a click keeps the tab open", async () => {
    const { api, injected, origins, tabs } = start([PATTERN]);
    tabs.push({ id: 1, url: client });
    origins.clear();
    api.permissions.onRemoved.emit({ origins: [PATTERN] });
    await settle();
    expect(injected).toEqual([{ tabId: 1, script: "revoke" }]);
  });
});

const replacements = ({ injected }: Pick<ReturnType<typeof start>, "injected">) =>
  injected.filter(({ script }) => script === "replace");

describe("connection intent", () => {
  test("replaces the page once, whichever of the two signals comes first", async () => {
    const { api, injected, local, origins, session, tabs } = start();
    tabs.push(TAB);
    const requestId = await saveIntent(api, intent);
    origins.add(PATTERN);
    api.permissions.onAdded.emit({ origins: [PATTERN] });
    await send(api, { type: "finish-connection", requestId });
    expect(replacements({ injected })).toEqual(replaced);
    expect(session.get(requestId)).toEqual({ done: true, expiresAt: Date.now() + INTENT_TTL_MS });
    // Only a sign-in switches automatic opening on.
    expect(local.has("auto-open")).toBe(false);
  });

  test("finishes without the popup when access precedes the write", async () => {
    const { api, injected, origins, tabs } = start();
    tabs.push(TAB);
    origins.add(PATTERN);
    api.permissions.onAdded.emit({ origins: [PATTERN] });
    await settle();
    expect(replacements({ injected })).toEqual([]);
    await saveIntent(api, intent);
    await settle();
    expect(replacements({ injected })).toEqual(replaced);
  });

  test.each([
    { name: "expired", entry: { search: appSearch(address), tabId: TAB.id, expiresAt: 0 } },
    {
      name: "damaged",
      entry: { search: "?server=bad", tabId: TAB.id, expiresAt: Number.MAX_SAFE_INTEGER },
    },
  ])("an $name entry is removed on read", async ({ entry }) => {
    const { api, injected, origins, session, tabs } = start();
    tabs.push(TAB);
    session.set("connection-intent:old", entry);
    origins.add(PATTERN);
    api.permissions.onAdded.emit({ origins: [PATTERN] });
    await settle();
    expect(replacements({ injected })).toEqual([]);
    expect([...session.keys()].filter((key) => !key.startsWith("startup-error:"))).toEqual([]);
  });

  test.each([
    { name: "after its time", delay: INTENT_TTL_MS },
    { name: "for access to another host", granted: "https://other.example/*" },
  ])("does nothing $name", async ({ delay = 0, granted = PATTERN }) => {
    const { api, injected, origins, tabs } = start();
    tabs.push(TAB);
    await saveIntent(api, intent);
    origins.add(granted);
    vi.setSystemTime(Date.now() + delay);
    api.permissions.onAdded.emit({ origins: [granted] });
    await settle();
    expect(replacements({ injected })).toEqual([]);
  });
});

describe("messages", () => {
  const embed = { type: "embed", search: appSearch(address) };

  test.each([
    { name: "the judge it was opened for", tab: { url: TAB.url }, isAllowed: true },
    { name: "a site that has lost its access", tab: { url: TAB.url }, origins: [] },
    { name: "another site", tab: { url: "https://evil.example/" } },
    { name: "a judge on another port", tab: { url: "https://judge.example:8443/new-client" } },
    { name: "a tab with a hidden address", tab: {} },
    { name: "a page without a tab" },
  ])("app.html inside $name", async ({ isAllowed = false, origins = [PATTERN], tab }) => {
    const { api } = start(origins);
    expect(await send(api, embed, { tab, frameId: 2, url: `${EXTENSION_URL}/app.html` })).toEqual([
      [isAllowed],
    ]);
  });

  test.each([
    ["a page of the judge", { url: TAB.url }],
    ["an extension with a similar address", { url: `${EXTENSION_URL}-evil/popup.html` }],
    ["another extension", { id: "other" }],
  ])("%s is not heard", async (_name, sender) => {
    const { api, injected } = start([PATTERN]);
    expect(await send(api, { type: "finish-connection", requestId: "req-1" }, sender)).toBe(
      "ignored",
    );
    expect(await send(api, { type: "flush-app", tabId: TAB.id }, sender)).toBe("ignored");
    expect(injected).toEqual([]);
  });

  test("the popup sender is accepted for flush-app", async () => {
    const { api } = start([PATTERN]);
    expect(await send(api, { type: "flush-app", tabId: TAB.id })).toEqual([[true]]);
  });

  test("stands for the calls that Firefox does not give to a framed page", async () => {
    const { api, takeFailure, rules } = start([PATTERN]);
    expect(await send(api, { type: "has-access", origins: [PATTERN] })).toEqual([[true]]);
    expect(await send(api, { type: "has-access", origins: ["https://x.example/*"] })).toEqual([
      [false],
    ]);
    expect(await send(api, { type: "update-rules", origin: "http://judge.example" })).toBe(
      "ignored",
    );
    expect(await send(api, { type: "update-rules", rules: { removeRuleIds: [1] } })).toBe(
      "ignored",
    );
    const frame = { tab: TAB, frameId: 2, url: `${EXTENSION_URL}/app.html${appSearch(address)}` };
    expect(
      await send(api, { type: "update-rules", origin: "https://other.example" }, frame),
    ).toEqual([[{ error: "update-rules: Error: Unexpected judge origin" }]]);
    expect(rules).toEqual([]);
    expect(
      await send(api, { type: "update-rules", origin: address.instance.origin }, frame),
    ).toEqual([[true]]);
    expect(rules).toMatchObject([
      {
        removeRuleIds: [expect.any(Number)],
        addRules: [{ condition: { urlFilter: "|https://judge.example/" } }],
      },
    ]);
    vi.spyOn(api.permissions, "contains").mockRejectedValueOnce(new Error("busy"));
    expect(await send(api, { type: "has-access", origins: [PATTERN] })).toEqual([
      [{ error: "has-access: Error: busy" }],
    ]);
    expect(await takeFailure()).toBe(true);
  });
});

test("a saved draft does not touch the tabs", async () => {
  const { api, injected, tabs } = start([PATTERN]);
  tabs.push(TAB);
  await api.storage.local.set({ "app:draft": "print(1)" });
  await settle();
  expect(injected).toEqual([]);
});

test("forgets another site without access but remembers the choice for the built-in one", async () => {
  const { api, local, origins } = start([PATTERN]);
  await setAutoOpen(api, PATTERN, true);
  await setAutoOpen(api, "https://contest.solutions/*", false);
  await setBannerHidden(api, PATTERN, true);
  origins.clear();
  api.permissions.onRemoved.emit({ origins: [PATTERN] });
  await settle();
  expect(local.get("auto-open")).toEqual({ "https://contest.solutions/*": false });
  expect(local.get("hidden-banners")).toEqual([]);
});

test("waits for the inspected document to acknowledge the connection", async () => {
  const { api, session, tabs } = start([PATTERN]);
  tabs.push(TAB);
  const requestId = await saveIntent(api, { ...intent, documentId: "first" });
  const delivery = vi.spyOn(api.tabs, "sendMessage").mockResolvedValue(false);
  api.permissions.onAdded.emit({ origins: [PATTERN] });
  expect(await send(api, { type: "finish-connection", requestId })).toEqual([
    [{ error: expect.stringContaining("tabs.sendMessage") as unknown }],
  ]);
  expect([...session.keys()].filter((key) => !key.startsWith("startup-error:"))).toEqual([]);
  expect(delivery).toHaveBeenCalledExactlyOnceWith(
    TAB.id,
    {
      type: "replace",
      token: "doc",
      search: appSearch(address),
      requestId,
      expiresAt: Date.now() + INTENT_TTL_MS,
    },
    { documentId: "first" },
  );
});

test("revoked network access returns the permission error", async () => {
  const { api } = start([]);
  const frame = { tab: TAB, frameId: 2, url: `${EXTENSION_URL}/app.html${appSearch(address)}` };
  expect(await send(api, { type: "update-rules", origin: address.instance.origin }, frame)).toEqual(
    [[{ error: "update-rules: Error: Missing host permission" }]],
  );
});

test("revoking access cancels an in-flight connection even if access is regranted", async () => {
  const { api, injected, origins, session, tabs } = start();
  tabs.push(TAB);
  const requestId = await saveIntent(api, intent);
  const detect = Promise.withResolvers<[{ documentId: string; result: unknown }]>();
  const execute = vi.mocked(api.scripting.executeScript);
  const baseExecute = execute.getMockImplementation();
  execute.mockImplementation(async (injection) =>
    injection.files?.[0] === "/detect.js"
      ? await detect.promise
      : ((await baseExecute?.(injection)) ?? []),
  );
  origins.add(PATTERN);
  api.permissions.onAdded.emit({ origins: [PATTERN] });
  await settle();
  origins.delete(PATTERN);
  api.permissions.onRemoved.emit({ origins: [PATTERN] });
  await settle();
  origins.add(PATTERN);
  api.permissions.onAdded.emit({ origins: [PATTERN] });
  detect.resolve([
    {
      documentId: "first",
      result: { kind: "contest", token: "doc", name: "", search: appSearch(address) },
    },
  ]);
  await settle();
  expect(replacements({ injected })).toEqual([]);
  expect(session.has(requestId)).toBe(false);
});

test("losing focus disables auto-delivery without breaking explicit finish-connection", async () => {
  const { api, injected, origins, tabs } = start();
  tabs.push(TAB, { id: 5, url: "https://other.example/" });
  const requestId = await saveIntent(api, intent);
  origins.add(PATTERN);
  api.permissions.onAdded.emit({ origins: [PATTERN] });
  await settle();
  expect(replacements({ injected })).toEqual([]);
  expect(await send(api, { type: "finish-connection", requestId })).toEqual([[true]]);
  expect(replacements({ injected })).toEqual(replaced);
});

test("broad permission allows saving settings and startup errors survive background restart", async () => {
  const { api, origins, tabs } = start(["https://*/*"]);
  vi.spyOn(api.permissions, "contains").mockImplementation(async ({ origins: requested }) => {
    await Promise.resolve();
    return requested.every((origin) => origins.has(origin) || origins.has("https://*/*"));
  });
  expect(
    await send(api, { type: "setting", key: "auto-open", pattern: PATTERN, isOn: true }),
  ).toEqual([[true]]);
  tabs.push(TAB);
  api.runtime.onMessage.emit(
    { type: "startup-error", error: "Error: boom" },
    { id: api.runtime.id, tab: TAB, url: TAB.url },
    vi.fn(),
  );
  await settle();
  const respond = vi.fn();
  // Simulate a fresh background instance sharing the same storage.session.
  api.runtime.onMessage.listeners.length = 0;
  const { startBackground } = await import("../src/background/start-background.ts");
  startBackground(api);
  api.runtime.onMessage.emit(
    "take-background-error",
    { id: api.runtime.id, url: `${EXTENSION_URL}/popup.html` },
    respond,
  );
  await settle();
  expect(respond).toHaveBeenCalledWith({ error: "Error: boom" });
});

test("locks storage.local to trusted contexts, clears saved sessions on revoke, and exposes only flags to pages", async () => {
  const { accessLevels, api, local, origins, tabs } = start([
    "https://contest.solutions/*",
    PATTERN,
  ]);
  await settle();
  expect(accessLevels).toEqual(["TRUSTED_CONTEXTS"]);

  const keptKey = 'app:bj:account:["https://contest.solutions","/cgi-bin/new-client"]';
  const revokedKey = 'app:bj:account:["https://judge.example","/cgi-bin/new-client"]';
  const payload = JSON.stringify({
    instance: { origin: "https://judge.example", entryPath: "/cgi-bin/new-client" },
    user: { id: "1", login: "alice", displayName: "Alice" },
    pair: { SID: "0123456789abcdef", EJSID: "fedcba9876543210" },
  });
  const legacyKey = keptKey.replace("/cgi-bin/", "/old/");
  const encrypted = { iv: [1], data: [2] };
  await api.storage.local.set({
    [keptKey]: encrypted,
    [revokedKey]: encrypted,
    [legacyKey]: payload,
  });
  tabs.push(TAB);

  const languages = vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US"]);
  try {
    const pageReply = await send(api, "page-settings", { url: TAB.url, frameId: 0 });
    expect(pageReply).toEqual([[{ isAutoOpen: false, isBannerHidden: false, locale: "en" }]]);
    expect(JSON.stringify(pageReply)).not.toContain("0123456789abcdef");
  } finally {
    languages.mockRestore();
  }

  expect(await send(api, "page-settings", { url: TAB.url, frameId: 1 })).toBe("ignored");
  expect(
    await send(api, "page-settings", {
      url: "https://other.example/cgi-bin/new-client",
      frameId: 0,
    }),
  ).toEqual([[false]]);

  origins.delete(PATTERN);
  api.permissions.onRemoved.emit({ origins: [PATTERN] });
  await settle();
  expect(local.has(revokedKey)).toBe(false);
  expect(local.has(keptKey)).toBe(true);
  expect(local.has(legacyKey)).toBe(false);
});

test("broadcasts interface language changes to open judge tabs in strict order", async () => {
  const languages = vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US"]);
  try {
    const { api, sent, tabs } = start([PATTERN]);
    await settle();
    tabs.push(TAB, { id: 2, url: "https://judge.example/news" });
    sent.length = 0;

    await send(api, { type: "interface-language", locale: "ru" });
    await settle();
    expect(sent).toEqual([[TAB.id, { type: "interface-language", locale: "ru" }, { frameId: 0 }]]);

    // Rapid en -> ru -> en with a slow first tabs.query must never deliver stale ru after en.
    sent.length = 0;
    const slowQuery = Promise.withResolvers<Awaited<ReturnType<typeof api.tabs.query>>>();
    const originalQuery = api.tabs.query;
    vi.spyOn(api.tabs, "query")
      .mockImplementationOnce(() => slowQuery.promise)
      .mockImplementation((query) => originalQuery(query));

    await send(api, { type: "interface-language", locale: "en" });
    await send(api, { type: "interface-language", locale: "ru" });
    await send(api, { type: "interface-language", locale: "en" });
    slowQuery.resolve(tabs);
    await settle();
    expect(sent).toEqual([[TAB.id, { type: "interface-language", locale: "en" }, { frameId: 0 }]]);
  } finally {
    languages.mockRestore();
  }
});

test("queues manual interface-language writes after background initialization so init cannot overwrite them", async () => {
  const languages = vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US"]);
  try {
    const { api, initializeLocale, local } = start([PATTERN]);
    await settle();
    const delayedRead = Promise.withResolvers<Record<string, unknown>>();
    const originalGet = api.storage.local.get;
    vi.spyOn(api.storage.local, "get")
      .mockImplementationOnce(() => delayedRead.promise)
      .mockImplementation((key) => originalGet(key));

    const init = initializeLocale();
    const manual = send(api, { type: "interface-language", locale: "ru" });
    delayedRead.resolve({});
    await init;
    expect(await manual).toEqual([[true]]);
    expect(local.get("interface-language")).toBe("ru");
  } finally {
    languages.mockRestore();
  }
});
