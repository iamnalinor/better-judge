// @vitest-environment jsdom
import { expect, test, vi } from "vitest";

import { passwordOffers } from "../src/app/password-offer.ts";
import { hasRelayedPassword } from "../src/background/password-offer.ts";
import { pageState } from "../src/page/document-state.ts";
import { hasOfferedPassword } from "../src/page/password-offer.ts";

const { send } = vi.hoisted(() => ({ send: vi.fn<() => Promise<boolean>>() }));
vi.mock("@wxt-dev/browser", () => ({ browser: { runtime: { sendMessage: send } } }));
const credentials = { login: "alice", password: "test-only" };
test("offers neither read credentials nor send a stale account", async () => {
  const store = passwordOffers(() => "other");
  await store.store(credentials);
  expect(await store.get()).toBeNull();
  expect(send).not.toHaveBeenCalled();
});
test("rejects a different port, path, detached app or revoked access", async () => {
  const site = "https://judge.example:8443/cgi-bin/new-client";
  const url = `chrome-extension://example/app.html?server=${encodeURIComponent(site)}`;
  const api = {
    permissions: { contains: vi.fn().mockResolvedValue(true) },
    tabs: { query: vi.fn(), sendMessage: send },
    scripting: { executeScript: vi.fn() },
  };
  const message = { ...credentials, writer: "active" };
  for (const address of [site.replace(":8443", ""), site.replace("cgi-bin", "other")]) {
    expect(
      await hasRelayedPassword(api, { url, frameId: 2, tab: { id: 3, url: address } }, message),
    ).toBe(false);
  }
  const sender = { url, frameId: 2, tab: { id: 3, url: site } };
  expect(await hasRelayedPassword(api, { ...sender, frameId: 0 }, message)).toBe(false);
  api.permissions.contains.mockResolvedValue(false);
  expect(await hasRelayedPassword(api, sender, message)).toBe(false);
  expect(send).not.toHaveBeenCalled();
  api.permissions.contains.mockResolvedValue(true);
  send.mockResolvedValue(true);
  expect(await hasRelayedPassword(api, sender, message)).toBe(true);
  expect(send).toHaveBeenCalledWith(
    3,
    expect.objectContaining({ origin: "https://judge.example:8443" }),
    { frameId: 0 },
  );
});
test("a previous iframe cannot offer credentials after replacement", async () => {
  pageState.host = document.body;
  pageState.writer = "new";
  expect(
    await hasOfferedPassword({
      ...credentials,
      origin: location.origin,
      entryPath: location.pathname,
      writer: "old",
    }),
  ).toBe(false);
});
