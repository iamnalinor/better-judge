import type { Page } from "playwright";

import assert from "node:assert/strict";

async function assetFailure(page: Page) {
  const failure = await page.evaluate(async () => {
    try {
      await globalThis.window.judge.preload("c");
    } catch (error) {
      if (error instanceof Error && "kind" in error && "retryable" in error) {
        return { kind: error.kind, retryable: error.retryable, message: error.message };
      }
      throw error;
    }
    throw new Error("Preload unexpectedly succeeded");
  });
  assert.equal(await page.locator("iframe").count(), 0);
  return failure;
}
export async function brokenAssets(page: Page): Promise<void> {
  await page.reload();
  const manifestUrl = "**/assets/native.json";
  for (const [status, kind, retryable] of [
    [404, "notFound", false],
    [403, "forbidden", false],
    [503, "offline", true],
  ] as const) {
    await page.route(manifestUrl, async (route) => {
      await route.fulfill({ status });
    });
    assert.deepEqual(await assetFailure(page), {
      kind,
      retryable,
      message: `${kind} (HTTP ${status})`,
    });
    await page.unroute(manifestUrl);
  }
  await page.route(manifestUrl, async (route) => {
    await route.abort("connectionreset");
  });
  assert.deepEqual(await assetFailure(page), {
    kind: "offline",
    retryable: true,
    message: "offline (runner-asset-transport)",
  });
  await page.unroute(manifestUrl);

  const chunkUrl = "**/native.*.gz";
  await page.route(chunkUrl, async (route) => {
    await route.fulfill({ body: "damaged file" });
  });
  assert.deepEqual(await assetFailure(page), {
    kind: "protocol",
    retryable: false,
    message: "protocol (runner-asset-checksum)",
  });
  await page.unroute(chunkUrl);
}
