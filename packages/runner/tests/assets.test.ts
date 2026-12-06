import { afterEach, describe, expect, it, vi } from "vitest";

import { loadAssets } from "../src/pool/assets.ts";
import { manifest, MAX_ASSET } from "../src/protocol.ts";

describe("runner asset downloads", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([true, false])("stops oversized bodies (Content-Length: %s)", async (hasLength) => {
    const cancel = vi.fn();
    const block = new Uint8Array(1024 * 1024);
    let reads = 0;
    const body = new ReadableStream(
      {
        pull(controller) {
          reads++;
          if (reads <= 26) {
            controller.enqueue(block);
          } else {
            controller.close();
          }
        },
        cancel,
      },
      { highWaterMark: 0 },
    );
    const headers = hasLength ? { "Content-Length": String(MAX_ASSET + 1) } : {};
    const response = new Response(body, { headers });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ "engine.js": ["native.engine.js.1234.gz"] }))
        .mockResolvedValueOnce(response),
    );
    await expect(
      loadAssets("c", new URL("https://assets.example/runner/"), new AbortController().signal),
    ).rejects.toMatchObject({
      kind: "protocol",
      retryable: false,
      message: "protocol (runner-asset-size)",
    });
    expect(reads).toBe(hasLength ? 0 : 26);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("reports an interrupted response as a retryable transport failure", async () => {
    const body = new ReadableStream({
      pull(controller) {
        controller.error(new TypeError("Connection interrupted"));
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body)));
    await expect(
      loadAssets("c", new URL("https://assets.example/runner/"), new AbortController().signal),
    ).rejects.toMatchObject({
      kind: "offline",
      retryable: true,
      message: "offline (runner-asset-transport)",
    });
  });
});

it("validates static manifest names as asset basenames", () => {
  expect(manifest.safeParse({ "engine.js": ["native.engine.js.1234.gz"] }).success).toBe(true);
  for (const name of [".", "..", "asset/file.gz"]) {
    expect(manifest.safeParse({ "engine.js": [name] }).success).toBe(false);
  }
});
