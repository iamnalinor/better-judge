import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { INTENT_TTL_MS, saveIntent } from "../src/storage/connection-intent.ts";
import { PAGE_SCRIPT_ID } from "../src/background/page-scripts.ts";
import { startBackground } from "../src/background/start-background.ts";
import { appSearch } from "../src/domain/app-address.ts";
import { setAutoOpen } from "../src/domain/auto-open.ts";
import { setBannerHidden } from "../src/domain/hidden-banners.ts";
import { createFakeBrowser, EXTENSION_URL } from "./support/fake-browser.ts";

const PATTERN = "https://judge.example/*";
const address = {
  instance: { origin: "https://judge.example", entryPath: "/cgi-bin/new-client" },
  contestId: "7",
};
const TAB = { id: 3, url: "https://judge.example/cgi-bin/new-client?contest_id=7" };
const intent = { address, tabId: TAB.id };
const replaced = [{ tabId: TAB.id, script: "replace" }];

const start = (origins?: readonly string[]) => {
  const browser = createFakeBrowser(origins);
  const onError = vi.fn<(error: unknown) => void>();
  startBackground(browser.api, onError);
  return { ...browser, onError };
};
const settle = async () => {
  await vi.advanceTimersByTimeAsync(0);
};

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
  ]) {
    expect(event.listeners).toHaveLength(1);
  }
});

describe("banner registration", () => {
  test("repeated events register the script once", async () => {
    const { api, calls, onError, scripts } = start();
    api.runtime.onInstalled.emit();
    api.runtime.onStartup.emit();
    api.runtime.onStartup.emit();
    await settle();
    expect(calls).toEqual(["register"]);
    expect(scripts.get(PAGE_SCRIPT_ID)?.matches).toEqual(["https://contest.solutions/*"]);
    expect(onError).not.toHaveBeenCalled();
  });

  test("follows granted and revoked hosts and disappears with the last one", async () => {
    const { api, origins, scripts } = start();
    api.runtime.onInstalled.emit();
    origins.add(PATTERN);
    api.permissions.onAdded.emit();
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
    const { api, onError, scripts } = start();
    vi.spyOn(api.permissions, "getAll").mockRejectedValueOnce(new Error("busy"));
    api.runtime.onInstalled.emit();
    api.runtime.onStartup.emit();
    await settle();
    expect(onError).toHaveBeenCalledOnce();
    expect(scripts.size).toBe(1);
  });
});

describe("open tabs", () => {
  const client = "https://judge.example/cgi-bin/new-client?contest_id=1";
  test("get the banner without a reload when the extension is installed", async () => {
    const { api, injected, onError, tabs } = start([PATTERN]);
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
    api.permissions.onAdded.emit();
    await settle();
    expect(injected).toEqual([{ tabId: 1, script: "/page.js" }]);
    expect(onError).not.toHaveBeenCalled();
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

const send = async (api: ReturnType<typeof start>["api"], message: unknown, sender = {}) => {
  const respond = vi.fn<(answer: unknown) => void>();
  const own = { id: api.runtime.id, url: `${EXTENSION_URL}/app.html` };
  const [isHeard] = api.runtime.onMessage.emit(message, { ...own, ...sender }, respond);
  await settle();
  return isHeard === true ? respond.mock.calls : "ignored";
};

const replacements = ({ injected }: Pick<ReturnType<typeof start>, "injected">) =>
  injected.filter(({ script }) => script === "replace");

describe("connection intent", () => {
  test("replaces the page once, whichever of the two signals comes first", async () => {
    const { api, injected, local, origins, session, tabs } = start();
    tabs.push(TAB);
    await saveIntent(api, intent);
    origins.add(PATTERN);
    api.permissions.onAdded.emit();
    await send(api, { type: "finish-connection" });
    expect(replacements({ injected })).toEqual(replaced);
    expect(session.size).toBe(0);
    expect(local.get("auto-open")).toEqual({ [PATTERN]: true });
  });

  test("waits for the popup when access is granted before the intent is stored", async () => {
    const { api, injected, origins, tabs } = start();
    tabs.push(TAB);
    origins.add(PATTERN);
    api.permissions.onAdded.emit();
    await settle();
    expect(replacements({ injected })).toEqual([]);
    await saveIntent(api, intent);
    await send(api, { type: "finish-connection" });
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
    session.set("connection-intent", entry);
    origins.add(PATTERN);
    api.permissions.onAdded.emit();
    await settle();
    expect(replacements({ injected })).toEqual([]);
    expect(session.size).toBe(0);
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
    api.permissions.onAdded.emit();
    await settle();
    expect(replacements({ injected })).toEqual([]);
  });
});

describe("messages", () => {
  const embed = { type: "embed", search: appSearch(address) };

  test("the popup replaces the page of its tab", async () => {
    const { api, injected } = start();
    expect(
      await send(api, { type: "open-app", tabId: TAB.id, search: appSearch(address) }),
    ).toEqual([[true]]);
    expect(injected).toEqual(replaced);
  });

  test.each([
    ["a page of the judge", { url: TAB.url }],
    ["an extension with a similar address", { url: `${EXTENSION_URL}-evil/popup.html` }],
    ["another extension", { id: "other" }],
  ])("%s is not heard", async (_name, sender) => {
    const { api, injected } = start([PATTERN]);
    expect(
      await send(api, { type: "open-app", tabId: TAB.id, search: appSearch(address) }, sender),
    ).toBe("ignored");
    expect(injected).toEqual([]);
  });

  test.each([
    { name: "the judge it was opened for", tab: { url: TAB.url }, isAllowed: true },
    { name: "a site that has lost its access", tab: { url: TAB.url }, origins: [] },
    { name: "another site", tab: { url: "https://evil.example/" } },
    { name: "a judge on another port", tab: { url: "https://judge.example:8443/new-client" } },
    { name: "a tab with a hidden address", tab: {} },
    { name: "a page without a tab" },
  ])("app.html inside $name", async ({ isAllowed = false, origins = [PATTERN], tab }) => {
    const { api } = start(origins);
    expect(await send(api, embed, { tab })).toEqual([[isAllowed]]);
  });

  test("stands for the calls that Firefox does not give to a framed page", async () => {
    const { api, onError, rules } = start([PATTERN]);
    expect(await send(api, { type: "has-access", origins: [PATTERN] })).toEqual([[true]]);
    expect(await send(api, { type: "has-access", origins: ["https://x.example/*"] })).toEqual([
      [false],
    ]);
    expect(await send(api, { type: "update-rules", rules: { removeRuleIds: [1] } })).toBe(
      "ignored",
    );
    expect(await send(api, { type: "update-rules", origin: "https://other.example" })).toEqual([
      [false],
    ]);
    expect(rules).toEqual([]);
    expect(await send(api, { type: "update-rules", origin: address.instance.origin })).toEqual([
      [true],
    ]);
    expect(rules).toEqual([
      {
        removeRuleIds: [expect.any(Number)],
        addRules: [
          expect.objectContaining({
            condition: expect.objectContaining({ urlFilter: "|https://judge.example/" }),
          }),
        ],
      },
    ]);
    vi.spyOn(api.permissions, "contains").mockRejectedValueOnce(new Error("busy"));
    expect(await send(api, { type: "has-access", origins: [PATTERN] })).toEqual([
      [{ error: "has-access: Error: busy" }],
    ]);
    expect(onError).toHaveBeenCalledOnce();
  });
});

test("forgets another site without access but remembers the choice for the native one", async () => {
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

test("waits for the inspected document to acknowledge the connection", async () => {
  const { api } = start([PATTERN]);
  await saveIntent(api, { ...intent, documentId: "first" });
  const deliver = vi.spyOn(api.tabs, "sendMessage").mockResolvedValue(false);
  expect(await send(api, { type: "finish-connection" })).toEqual([
    [{ error: expect.stringContaining("tabs.sendMessage") }],
  ]);
  expect(deliver).toHaveBeenCalledWith(
    TAB.id,
    { type: "replace", search: appSearch(address) },
    { documentId: "first" },
  );
});
