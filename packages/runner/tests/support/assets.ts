import type { Page } from "playwright";

import assert from "node:assert/strict";

import { manifest } from "../../src/protocol.ts";

async function assetFailure(page: Page, family: "c" | "python" = "c") {
  const failure = await page.evaluate(async (language) => {
    try {
      await globalThis.window.judge.preload(language);
    } catch (error) {
      if (error instanceof Error && "kind" in error && "retryable" in error) {
        return { kind: error.kind, retryable: error.retryable, message: error.message };
      }
      throw error;
    }
    throw new Error("Preload unexpectedly succeeded");
  }, family);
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

  const frameUrl = "**/assets/sandbox.html";
  await page.route(frameUrl, async (route) => {
    await route.fulfill({ status: 302, headers: { location: "/probe" } });
  });
  assert.deepEqual(await assetFailure(page, "python"), {
    kind: "offline",
    retryable: true,
    message: "offline (runner-asset-transport)",
  });
  await page.unroute(frameUrl);
}

export async function manifestRecovery(page: Page): Promise<void> {
  for (const [family, group, missing] of [
    ["c", "native", "engine.js"],
    ["python", "python", "python_stdlib.zip"],
  ] as const) {
    await page.reload();
    const url = `**/assets/${group}.json`;
    await page.route(url, async (route) => {
      const response = await route.fetch();
      const files = manifest.parse(await response.json());
      const incomplete = Object.fromEntries(
        Object.entries(files).filter(([name]) => name !== missing),
      );
      await route.fulfill({ json: incomplete });
    });
    assert.deepEqual(await assetFailure(page, family), {
      kind: "protocol",
      retryable: false,
      message: "protocol (runner-asset-manifest)",
    });
    await page.unroute(url);
    await page.evaluate(async (language) => {
      await globalThis.window.judge.preload(language);
    }, family);
    await page.evaluate(() => {
      globalThis.window.judge.dispose();
    });
  }
}

export function sandboxPolicy(bootstrap: string): string {
  // srcdoc also inherits the host policy. Permit only the generated inline bootstrap.
  const hash = /'sha256-[A-Za-z0-9+/=]+'/u.exec(bootstrap)?.[0];
  assert.ok(hash !== undefined);
  return `default-src 'self'; script-src 'self' ${hash} 'wasm-unsafe-eval'; worker-src blob:`;
}
