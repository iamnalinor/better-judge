import { expect, test, vi } from "vitest";

import { BANNER_SCRIPT_ID } from "../src/background/banner-registration.ts";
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

test("only options can change granted sites, and concurrent writes accumulate", async () => {
  const { api, change } = start();
  const ignored = change(first, "https://judge.example/");
  const one = change(first);
  const two = change(second);
  const invalid = change("https://third.example/*");
  await vi.waitFor(() => {
    expect(invalid).toHaveBeenCalledWith({
      error: expect.stringContaining("permissions.contains"),
    });
  });
  expect(ignored).not.toHaveBeenCalled();
  expect(one).toHaveBeenCalledWith(true);
  expect(two).toHaveBeenCalledWith(true);
  expect(await readHiddenBanners(api)).toEqual([first, second]);
});

test.each(["startup", "removed"])(
  "removes orphaned choices on %s and restores the banner on regrant",
  async (event) => {
    const { api, change, origins, scripts, tabs } = start();
    const reply = change(first);
    await vi.waitFor(() => {
      expect(reply).toHaveBeenCalledWith(true);
    });
    tabs.push({ id: 3 }, { id: 4 });
    const send = vi.spyOn(api.tabs, "sendMessage");
    origins.delete(first);
    if (event === "startup") {
      api.runtime.onStartup.emit();
    } else {
      api.permissions.onRemoved.emit({ origins: [first] });
    }
    await vi.waitFor(async () => {
      expect(await readHiddenBanners(api)).toEqual([]);
    });
    if (event === "removed") {
      for (const id of [3, 4]) {
        expect(send).toHaveBeenCalledWith(id, { type: "remove-banner", origins: [first] });
      }
    }
    origins.add(first);
    api.permissions.onAdded.emit();
    await vi.waitFor(() => {
      expect(scripts.get(BANNER_SCRIPT_ID)).toMatchObject({
        matches: [first, second].toSorted(),
        excludeMatches: [],
      });
    });
  },
);

test("registration follows the script and timing, unrelated settings do not reinject", async () => {
  const { api, calls, scripts } = start();
  scripts.set(BANNER_SCRIPT_ID, {
    id: BANNER_SCRIPT_ID,
    matches: [first, second],
    excludeMatches: [],
    js: ["old.js"],
    runAt: "document_idle",
  });
  api.storage.local.onChanged.emit({ theme: {} });
  api.runtime.onStartup.emit();
  await vi.waitFor(() => {
    expect(calls).toEqual(["update"]);
  });
  expect(scripts.get(BANNER_SCRIPT_ID)?.js).toEqual(["/banner.js"]);
});
