import { expect, test, vi } from "vitest";

import { PAGE_SCRIPT_ID } from "../src/background/page-scripts.ts";
import { startBackground } from "../src/background/start-background.ts";
import { readHiddenBanners } from "../src/domain/hidden-banners.ts";
import { createFakeBrowser, EXTENSION_URL } from "./support/fake-browser.ts";

const first = "https://judge.example/*";
const second = "https://other.example/*";

const start = () => {
  const browser = createFakeBrowser([first, second]);
  const { api } = browser;
  startBackground(api);
  const change = (pattern: string, url = `${EXTENSION_URL}/options.html`) => {
    const reply = vi.fn();
    api.runtime.onMessage.emit(
      { type: "setting", key: "banner", pattern, isOn: false },
      { id: api.runtime.id, url },
      reply,
    );
    return reply;
  };
  return { ...browser, change };
};

test("only extension controls can change granted sites, and concurrent writes accumulate", async () => {
  const { api, change } = start();
  const ignored = change(first, "https://judge.example/");
  const one = change(first);
  const two = change(second);
  const invalid = change("https://third.example/*");
  await vi.waitFor(() => {
    expect(invalid).toHaveBeenCalledWith({
      error: "setting: Error: permissions.contains(https://third.example/*): false",
    });
  });
  expect(ignored).not.toHaveBeenCalled();
  expect(one).toHaveBeenCalledWith(true);
  expect(two).toHaveBeenCalledWith(true);
  expect(await readHiddenBanners(api)).toEqual([first, second]);
});

test.each(["startup", "removed"])(
  "removes orphaned choices on %s and reinjects the page script on regrant",
  async (event) => {
    const { api, change, origins, scripts, tabs, injected } = start();
    const reply = change(first);
    await vi.waitFor(() => {
      expect(reply).toHaveBeenCalledWith(true);
    });
    tabs.push({ id: 3, url: "https://judge.example/cgi-bin/new-client" }, { id: 4 });
    const sendMessage = vi.spyOn(api.tabs, "sendMessage");
    origins.delete(first);
    if (event === "startup") {
      api.runtime.onStartup.emit();
    } else {
      api.permissions.onRemoved.emit({ origins: [first] });
    }
    await vi.waitFor(async () => {
      expect(await readHiddenBanners(api)).toEqual([]);
    });
    expect(sendMessage.mock.calls).toEqual(
      event === "removed" ? [3, 4].map((id) => [id, { type: "revoke" }, { frameId: 0 }]) : [],
    );
    origins.add(first);
    api.permissions.onAdded.emit({ origins: [first] });
    await vi.waitFor(() => {
      expect(injected).toContainEqual({ tabId: 3, script: "/page.js" });
      expect(scripts.get(PAGE_SCRIPT_ID)).toMatchObject({
        matches: [first, second],
      });
    });
  },
);

test("registration follows the script and timing, unrelated settings do not reinject", async () => {
  const { api, calls, scripts, tabs, injected } = start();
  tabs.push({ id: 42, url: "https://judge.example/new-client" });
  const read = vi.spyOn(api.scripting, "getRegisteredContentScripts");
  scripts.set(PAGE_SCRIPT_ID, {
    id: PAGE_SCRIPT_ID,
    matches: [first, second],
    js: ["old.js"],
    runAt: "document_start",
  });
  api.storage.local.onChanged.emit({ theme: {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(read).not.toHaveBeenCalled();
  expect(injected).toEqual([]);
  api.runtime.onStartup.emit();
  await vi.waitFor(() => {
    expect(calls).toEqual(["update"]);
    expect(injected).toEqual([{ tabId: 42, script: "/page.js" }]);
  });
  expect(scripts.get(PAGE_SCRIPT_ID)?.js).toEqual(["/page.js"]);
});
