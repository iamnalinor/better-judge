import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { BANNER_SCRIPT_ID } from "../src/background/banner-registration.ts";
import { updateIconRules } from "../src/background/contest-icon.ts";
import { startBackground } from "../src/background/start-background.ts";
import { appSearch } from "../src/domain/app-address.ts";
import { setBannerHidden } from "../src/domain/hidden-banners.ts";
import { INTENT_TTL_MS, saveIntent } from "../src/storage/connection-intent.ts";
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
  const execute = browser.api.scripting.executeScript;
  vi.spyOn(browser.api.scripting, "executeScript").mockImplementation(async (injection) =>
    injection.files?.[0] === "/detect.js"
      ? [{ result: { kind: "contest", name: "", search: appSearch(address) } }]
      : await execute(injection),
  );
  startBackground(browser.api);
  const takeFailure = () => {
    const respond = vi.fn();
    browser.api.runtime.onMessage.emit(
      "take-background-error",
      { id: browser.api.runtime.id, url: `${EXTENSION_URL}/popup.html` },
      respond,
    );
    return respond.mock.calls[0]?.[0] as unknown;
  };
  return { ...browser, takeFailure };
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
    api.storage.session.onChanged,
    api.storage.local.onChanged,
  ]) {
    expect(event.listeners).toHaveLength(1);
  }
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

describe("banner registration", () => {
  test("repeated events register the script once", async () => {
    const { api, calls, takeFailure, scripts } = start();
    api.runtime.onInstalled.emit();
    api.runtime.onStartup.emit();
    api.runtime.onStartup.emit();
    await settle();
    expect(calls).toEqual(["register"]);
    expect(scripts.get(BANNER_SCRIPT_ID)?.matches).toEqual(["https://contest.solutions/*"]);
    expect(takeFailure()).toBe(true);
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
    api.permissions.onRemoved.emit({});
    await settle();
    expect(scripts.get(BANNER_SCRIPT_ID)?.matches).toEqual(["https://contest.solutions/*"]);
    origins.clear();
    api.permissions.onRemoved.emit({});
    api.permissions.onRemoved.emit({});
    await settle();
    expect(scripts.size).toBe(0);
  });

  test("notifies injected scripts even when a revoked tab has no visible URL", async () => {
    const { api } = start();
    vi.spyOn(api.tabs, "query").mockResolvedValue([{ id: 1 }]);
    const send = vi.spyOn(api.tabs, "sendMessage");
    api.permissions.onRemoved.emit({ origins: [PATTERN] });
    await settle();
    expect(send).toHaveBeenCalledExactlyOnceWith(1, { type: "remove-banner", origins: [PATTERN] });
  });

  test("a failed step does not stop the next one", async () => {
    const { api, takeFailure, scripts } = start();
    vi.spyOn(api.permissions, "getAll").mockRejectedValueOnce(new Error("busy"));
    api.runtime.onInstalled.emit();
    api.runtime.onStartup.emit();
    await settle();
    expect(takeFailure()).toEqual({ error: "Error: busy" });
    expect(takeFailure()).toBe(true);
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
    vi.spyOn(api.scripting, "executeScript").mockRejectedValueOnce(new Error("Injection failed"));
    api.runtime.onInstalled.emit();
    await settle();
    expect(injected).toEqual([]);
    expect(takeFailure()).toEqual({ error: "Error: Injection failed" });
    api.permissions.onAdded.emit();
    await settle();
    expect(injected).toEqual([{ tabId: 1, script: "/banner.js" }]);
    expect(takeFailure()).toBe(true);
  });

  test("reports a script error returned alongside a successful injection", async () => {
    const { api, injected, tabs, takeFailure } = start([PATTERN]);
    tabs.push({ id: 1, url: client }, { id: 2, url: client });
    vi.mocked(api.scripting.executeScript).mockResolvedValueOnce([
      { error: { message: "Banner failed" } },
    ]);
    api.runtime.onStartup.emit();
    await settle();
    expect(injected).toEqual([{ tabId: 2, script: "/banner.js" }]);
    expect(takeFailure()).toEqual({ error: "Error: Banner failed" });
  });

  test("never checks access for an insecure tab or a stored insecure address", async () => {
    const { api, tabs, session } = start();
    const hasAccess = vi.spyOn(api.permissions, "contains");
    tabs.push({ id: 1, url: client.replace("https:", "http:") });
    const instance = { ...address.instance, origin: "http://judge.example" };
    await saveIntent(api, { address: { instance }, tabId: 1 });
    api.runtime.onStartup.emit();
    await settle();
    expect(hasAccess).not.toHaveBeenCalled();
    expect(session.size).toBe(0);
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
    api.permissions.onRemoved.emit({});
    await settle();
    expect(injected).toEqual([{ tabId: 1, script: "removeBanner" }]);
  });
});

describe("connection intent", () => {
  test("opens the contest once, whichever of the two signals comes first", async () => {
    const { api, opened, origins, session } = start();
    await saveIntent(api, { address, tabId: 1 });
    origins.add(PATTERN);
    api.permissions.onAdded.emit();
    await settle();
    expect(opened).toEqual([appUrl]);
    expect(session.size).toBe(0);
  });

  test("finishes without the popup when the grant precedes the write", async () => {
    const { api, opened, origins } = start();
    origins.add(PATTERN);
    api.permissions.onAdded.emit();
    await settle();
    expect(opened).toEqual([]);
    await saveIntent(api, { address, tabId: 1 });
    await settle();
    expect(opened).toEqual([appUrl]);
  });

  test("expires and removes the stale entry", async () => {
    const { api, opened, origins, session } = start();
    await saveIntent(api, { address, tabId: 1 });
    origins.add(PATTERN);
    vi.setSystemTime(Date.now() + INTENT_TTL_MS);
    api.permissions.onAdded.emit();
    await settle();
    expect(opened).toEqual([]);
    expect(session.size).toBe(0);
  });

  test("removes a damaged entry on read", async () => {
    const { api, opened, origins, session } = start();
    session.set("connection-intent:damaged", {
      search: "?server=bad",
      tabId: 1,
      expiresAt: Date.now() + 1000,
    });
    origins.add(PATTERN);
    api.permissions.onAdded.emit();
    await settle();
    expect(opened).toEqual([]);
    expect(session.size).toBe(0);
  });

  test("retrying a closed prompt opens the same tab's contest only once", async () => {
    const { api, opened, origins } = start();
    await saveIntent(api, { address, tabId: 1 });
    await saveIntent(api, { address, tabId: 1 });
    await settle();
    origins.add(PATTERN);
    api.permissions.onAdded.emit();
    await settle();
    expect(opened).toEqual([appUrl]);
  });

  test("a refusal only cancels its own window", async () => {
    const { api, opened, origins } = start();
    const first = await saveIntent(api, { address, tabId: 1 });
    await saveIntent(api, { address, tabId: 2 });
    await api.storage.session.remove(first);
    origins.add(PATTERN);
    api.permissions.onAdded.emit();
    await settle();
    expect(api.scripting.executeScript).toHaveBeenCalledExactlyOnceWith({
      files: ["/detect.js"],
      target: { tabId: 2 },
    });
    expect(opened).toEqual([appUrl]);
  });

  test.each(["closed", "other origin", "other contest"])(
    "ignores a tab that changed: %s",
    async (change) => {
      const { api, opened, origins, session } = start();
      await saveIntent(api, { address, tabId: 1 });
      if (change === "closed") {
        vi.spyOn(api.tabs, "get").mockRejectedValue(new Error("Tab closed"));
      } else if (change === "other origin") {
        vi.spyOn(api.tabs, "get").mockResolvedValue({ url: "https://other.example/" });
      } else {
        vi.mocked(api.scripting.executeScript).mockResolvedValue([
          {
            result: {
              kind: "contest",
              name: "",
              search: appSearch({ ...address, contestId: "9" }),
            },
          },
        ]);
      }
      origins.add(PATTERN);
      api.permissions.onAdded.emit();
      await settle();
      expect(opened).toEqual([]);
      expect(session.size).toBe(0);
    },
  );

  test("ignores access granted to another host", async () => {
    const { api, opened, origins } = start();
    await saveIntent(api, { address, tabId: 1 });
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
    api.runtime.onMessage.emit(message, { id: api.runtime.id, url }, vi.fn());
    await settle();
    expect(opened).toHaveLength(count);
  });

  test("a failed banner click leaves a redacted cause for the popup", async () => {
    const { api, takeFailure } = start();
    vi.spyOn(api.tabs, "create").mockRejectedValue(
      new Error("No window https://judge.example/client?SID=fixture"),
    );
    api.runtime.onMessage.emit(
      message,
      { id: api.runtime.id, url: "https://judge.example/client" },
      vi.fn(),
    );
    await settle();
    expect(takeFailure()).toEqual({ error: "Error: No window https://judge.example/client" });
  });

  test("ignores other extensions", async () => {
    const { api, opened } = start();
    api.runtime.onMessage.emit(message, { id: "other", url: "https://judge.example/" }, vi.fn());
    await settle();
    expect(opened).toEqual([]);
  });

  test.each(["Tab closed", "No window"])(
    "returns the cause from tabs.create: %s",
    async (reason) => {
      const { api } = start();
      const respond = vi.fn();
      vi.spyOn(api.tabs, "create").mockRejectedValue(
        new Error(`${reason} https://judge.example/page?SID=secret`),
      );
      api.runtime.onMessage.emit(
        message,
        { id: api.runtime.id, url: `${EXTENSION_URL}/popup.html` },
        respond,
      );
      await settle();
      expect(respond).toHaveBeenCalledExactlyOnceWith({
        error: `Error: ${reason} https://judge.example/page`,
      });
    },
  );
});
