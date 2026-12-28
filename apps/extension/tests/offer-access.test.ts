import { expect, test, vi } from "vitest";

import { offerAccess, type OfferApi } from "../src/background/offer-access.ts";

test("asks the browser to offer access on participant pages once a tab has loaded", async () => {
  const addListener = vi.fn<OfferApi["tabs"]["onUpdated"]["addListener"]>();
  const addHostAccessRequest = vi.fn().mockRejectedValue(new Error("already has access"));
  const contains = vi.fn().mockResolvedValue(false);
  offerAccess({
    permissions: { addHostAccessRequest, contains },
    tabs: { onUpdated: { addListener } },
  });
  const listen = addListener.mock.calls[0]?.[0];
  listen?.(7, { status: "loading" });
  expect(addHostAccessRequest).not.toHaveBeenCalled();
  listen?.(7, { status: "complete" });
  await vi.waitFor(() => {
    expect(addHostAccessRequest).toHaveBeenCalledExactlyOnceWith({
      pattern: "https://*/*/new-client*",
      tabId: 7,
    });
  });
});

test("skips host access requests when all-sites access is already granted", async () => {
  const addListener = vi.fn<OfferApi["tabs"]["onUpdated"]["addListener"]>();
  const addHostAccessRequest = vi.fn().mockResolvedValue(undefined);
  const contains = vi.fn().mockResolvedValue(true);
  offerAccess({
    permissions: { addHostAccessRequest, contains },
    tabs: { onUpdated: { addListener } },
  });
  addListener.mock.calls[0]?.[0]?.(7, { status: "complete" });
  await Promise.resolve();
  expect(addHostAccessRequest).not.toHaveBeenCalled();
});

test("does not watch tabs in a browser without such requests", () => {
  const addListener = vi.fn();
  offerAccess({ permissions: {}, tabs: { onUpdated: { addListener } } });
  expect(addListener).not.toHaveBeenCalled();
});
