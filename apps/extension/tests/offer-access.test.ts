import { expect, test, vi } from "vitest";

import { offerAccess, type OfferApi } from "../src/background/offer-access.ts";

test("asks the browser to offer access on participant pages once a tab has loaded", () => {
  const addListener = vi.fn<OfferApi["tabs"]["onUpdated"]["addListener"]>();
  const addHostAccessRequest = vi.fn().mockRejectedValue(new Error("already has access"));
  offerAccess({ permissions: { addHostAccessRequest }, tabs: { onUpdated: { addListener } } });
  const listen = addListener.mock.calls[0]?.[0];
  listen?.(7, { status: "loading" });
  expect(addHostAccessRequest).not.toHaveBeenCalled();
  listen?.(7, { status: "complete" });
  expect(addHostAccessRequest).toHaveBeenCalledExactlyOnceWith({
    pattern: "https://*/*/new-client*",
    tabId: 7,
  });
});

test("does not watch tabs in a browser without such requests", () => {
  const addListener = vi.fn();
  offerAccess({ permissions: {}, tabs: { onUpdated: { addListener } } });
  expect(addListener).not.toHaveBeenCalled();
});
