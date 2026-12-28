import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { PATTERN, send, start, TAB } from "./support/background.ts";
import { EXTENSION_URL } from "./support/fake-browser.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test.each([
  { url: TAB.url, frameId: 0, operation: "storage.local.get(hidden-banners)" },
  { url: `${EXTENSION_URL}/app.html`, frameId: 2, operation: "app.html" },
])(
  "only the popup of the affected tab receives the sanitized $operation failure",
  async ({ url, frameId, operation }) => {
    const { api, tabs, session, local } = start([PATTERN]);
    tabs.push(TAB, { id: 5, url: TAB.url });
    const message = {
      type: "startup-error",
      error: `${operation} failed SID=marker password=marker`,
    };
    expect(await send(api, message, { tab: TAB, url, frameId })).toEqual([[true]]);
    expect(await send(api, "take-background-error")).toEqual([[true]]);
    tabs.pop();
    const reply = await send(api, "take-background-error");
    expect(JSON.stringify(reply).includes("marker")).toBe(false);
    expect(JSON.stringify(reply)).toContain(operation);
    expect([session.size, local.size]).toEqual([0, 0]);
  },
);
