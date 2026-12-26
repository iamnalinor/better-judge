import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { BANNER_SCRIPT_ID } from "../src/background/banner-registration.ts";
import { INTENT_TTL_MS, saveIntent } from "../src/background/connection-intent.ts";
import { startBackground } from "../src/background/start-background.ts";
import { appSearch } from "../src/domain/app-address.ts";
import { setBannerHidden } from "../src/domain/hidden-banners.ts";
import { createFakeBrowser, EXTENSION_URL } from "./support/fake-browser.ts";

const PATTERN = "https://judge.example/*";
const address = {
  instance: { origin: "https://judge.example", entryPath: "/cgi-bin/new-client" },
  contestId: "7",
};
const message = { type: "open-app", search: appSearch(address) };
const appUrl = `${EXTENSION_URL}/app.html${appSearch(address)}`;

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
    api.storage.local.onChanged,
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
    expect(scripts.get(BANNER_SCRIPT_ID)?.matches).toEqual(["https://contest.solutions/*"]);
    expect(onError).not.toHaveBeenCalled();
  });

  test("follows granted and revoked hosts and disappears with the last one", async () => {
    const { api, origins, scripts } = start();
    api.runtime.onInstalled.emit();
    origins.add(PATTERN);
    api.permissions.onAdded.emit();
    await settle();
    expect(scripts.get(BANNER_SCRIPT_ID)?.matches).toEqual([
      "https://contest.solutions/*",
      PATTERN,
    ]);
    origins.delete(PATTERN);
    api.permissions.onRemoved.emit();
    await settle();
    expect(scripts.get(BANNER_SCRIPT_ID)?.matches).toEqual(["https://contest.solutions/*"]);
    origins.clear();
    api.permissions.onRemoved.emit();
    api.permissions.onRemoved.emit();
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
    expect(injected).toEqual([{ tabId: 1, script: "/banner.js" }]);
    expect(onError).not.toHaveBeenCalled();
  });

  test("lose the banner when the user switches it off and get it back", async () => {
    const { api, injected, scripts, tabs } = start([PATTERN]);
    tabs.push({ id: 1, url: client });
    await setBannerHidden(api, PATTERN, true);
    await settle();
    expect(injected).toEqual([{ tabId: 1, script: "removeBanner" }]);
    expect(scripts.get(BANNER_SCRIPT_ID)?.excludeMatches).toEqual([PATTERN]);
    await setBannerHidden(api, PATTERN, false);
    await settle();
    expect(injected.at(-1)).toEqual({ tabId: 1, script: "/banner.js" });
    expect(scripts.get(BANNER_SCRIPT_ID)?.excludeMatches).toEqual([]);
  });

  test("lose the banner with the access, even while a click keeps the tab open", async () => {
    const { api, injected, origins, tabs } = start([PATTERN]);
    tabs.push({ id: 1, url: client });
    origins.clear();
    api.permissions.onRemoved.emit();
    await settle();
    expect(injected).toEqual([{ tabId: 1, script: "removeBanner" }]);
  });
});

describe("connection intent", () => {
  test("opens the contest once, whichever of the two signals comes first", async () => {
    const { api, opened, origins, session } = start();
    await saveIntent(api, address);
    origins.add(PATTERN);
    api.permissions.onAdded.emit();
    api.runtime.onMessage.emit({ type: "finish-connection" }, { id: api.runtime.id });
    await settle();
    expect(opened).toEqual([appUrl]);
    expect(session.size).toBe(0);
  });

  test("waits for the popup when access is granted before the intent is stored", async () => {
    const { api, opened, origins } = start();
    origins.add(PATTERN);
    api.permissions.onAdded.emit();
    await settle();
    expect(opened).toEqual([]);
    await saveIntent(api, address);
    api.runtime.onMessage.emit({ type: "finish-connection" }, { id: api.runtime.id });
    await settle();
    expect(opened).toEqual([appUrl]);
  });

  test("expires", async () => {
    const { api, opened, origins } = start();
    await saveIntent(api, address);
    origins.add(PATTERN);
    vi.setSystemTime(Date.now() + INTENT_TTL_MS);
    api.permissions.onAdded.emit();
    await settle();
    expect(opened).toEqual([]);
  });

  test("ignores access granted to another host", async () => {
    const { api, opened, origins } = start();
    await saveIntent(api, address);
    origins.add("https://other.example/*");
    api.permissions.onAdded.emit();
    await settle();
    expect(opened).toEqual([]);
  });
});

describe("messages", () => {
  test.each([
    ["the page of the same judge", "https://judge.example/cgi-bin/new-client?SID=1", 1],
    ["the popup", `${EXTENSION_URL}/popup.html`, 1],
    ["a page of another site", "https://evil.example/", 0],
    ["an extension with a similar address", `${EXTENSION_URL}-evil/popup.html`, 0],
  ])("open-app from %s", async (_name, url, count) => {
    const { api, opened } = start();
    api.runtime.onMessage.emit(message, { id: api.runtime.id, url });
    await settle();
    expect(opened).toHaveLength(count);
  });

  test("ignores other extensions and a tab that tries to finish a connection", async () => {
    const { api, opened, origins } = start();
    await saveIntent(api, address);
    origins.add(PATTERN);
    api.runtime.onMessage.emit(message, { id: "other", url: "https://judge.example/" });
    api.runtime.onMessage.emit({ type: "finish-connection" }, { id: api.runtime.id, tab: {} });
    await settle();
    expect(opened).toEqual([]);
  });
});
