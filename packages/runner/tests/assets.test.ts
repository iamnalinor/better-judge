import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadAssets, loadFrame } from "../src/pool/assets.ts";
import { manifest, MAX_ASSET, requiredAssets } from "../src/protocol.ts";

vi.mock(import("../src/protocol.ts"), async (original) => ({
  ...(await original()),
  MAX_COMPRESSED_BUNDLE: 25 * 1024 * 1024,
  MAX_EXPANDED_ASSET: 1024,
  MAX_EXPANDED_BUNDLE: 2048,
}));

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
    const files = Object.fromEntries(
      requiredAssets.native.map((name) => [name, [`native.${name}.1234.gz`]]),
    );
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json(files))
      .mockResolvedValueOnce(response);
    vi.stubGlobal("fetch", fetch);
    await expect(
      loadAssets("c", {
        base: new URL("https://assets.example/runner/"),
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({
      kind: "protocol",
      retryable: false,
      message: "protocol (runner-asset-size)",
      notice: {
        key: "asset",
        file: "native.engine.js.1234.gz",
        issue: { key: "assetSize", status: 200 },
      },
    });
    expect(reads).toBe(hasLength ? 0 : 26);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it.each([
    [1025, 1],
    [1024, 3],
  ])("stops oversized gzip output (%i bytes per asset)", async (size, downloads) => {
    const packed = gzipSync(Buffer.alloc(size));
    const hash = createHash("sha256").update(packed).digest("hex").slice(0, 16);
    const files = Object.fromEntries(
      requiredAssets.native.map((name) => [name, [`native.${name}.${hash}.gz`]]),
    );
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json(files))
      .mockImplementation(() => new Response(packed));
    vi.stubGlobal("fetch", fetcher);
    await expect(
      loadAssets("c", {
        base: new URL("https://assets.example/"),
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({
      kind: "protocol",
      retryable: false,
      message: "protocol (runner-asset-size)",
    });
    expect(fetcher).toHaveBeenCalledTimes(1 + downloads);
  });

  it("counts already downloaded parts against the compressed bundle limit", async () => {
    const first = new Uint8Array([31, 139]);
    const hash = createHash("sha256").update(first).digest("hex").slice(0, 16);
    const files = Object.fromEntries(
      requiredAssets.native.map((name) => [name, [`native.${name}.${hash}.gz`, "next.gz"]]),
    );
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json(files))
      .mockResolvedValueOnce(new Response(first))
      .mockResolvedValueOnce(
        new Response(null, { headers: { "Content-Length": String(MAX_ASSET) } }),
      );
    vi.stubGlobal("fetch", fetcher);
    await expect(
      loadAssets("c", {
        base: new URL("https://assets.example/"),
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow("protocol (runner-asset-size)");
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("reports the compressed bytes of every part as they arrive", async () => {
    const part = gzipSync(new Uint8Array(8));
    const hash = createHash("sha256").update(part).digest("hex").slice(0, 16);
    const files = Object.fromEntries(
      requiredAssets.native.map((name) => [name, [`native.${name}.${hash}.gz`]]),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: URL) => {
        await Promise.resolve();
        return url.pathname.endsWith(".json") ? Response.json(files) : new Response(part);
      }),
    );
    const received: number[] = [];
    await loadAssets("c", {
      base: new URL("https://assets.example/"),
      signal: new AbortController().signal,
      onBytes: (bytes) => {
        received.push(bytes);
      },
    });
    expect(received).toHaveLength(requiredAssets.native.length);
    expect(received.every((bytes) => bytes === part.byteLength)).toBe(true);
  });

  it("rejects an empty manifest before attempting to load the engine", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({})));
    await expect(
      loadAssets("c", {
        base: new URL("https://assets.example/runner/"),
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({
      kind: "protocol",
      retryable: false,
      message: "protocol (runner-asset-manifest)",
      notice: {
        key: "asset",
        file: "native.json",
        issue: { key: "assetMissing", files: requiredAssets.native.join(", ") },
      },
    });
  });

  it("reports an interrupted response as a retryable transport failure", async () => {
    const body = new ReadableStream({
      pull(controller) {
        controller.error(new TypeError("Connection interrupted"));
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body)));
    await expect(
      loadAssets("c", {
        base: new URL("https://assets.example/runner/"),
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({
      kind: "offline",
      retryable: true,
      message: "offline (runner-asset-transport)",
      notice: { key: "asset", file: "native.json", issue: { key: "assetRead", status: 200 } },
      uiDiagnostic: "Connection interrupted",
    });
  });

  it.each([
    ["Failed to fetch", "Failed to fetch"],
    ["unexpected redirect", "unexpected redirect"],
    [
      "Failed to fetch https://host/native.json?secret=hidden",
      "Failed to fetch https://host/native.json?secret=[скрыто]",
    ],
  ])("keeps and redacts the reported fetch diagnostic for %s", async (message, uiDiagnostic) => {
    const fetch = vi.fn().mockRejectedValue(new TypeError(message));
    vi.stubGlobal("fetch", fetch);
    await expect(
      loadAssets("c", {
        base: new URL("https://assets.example/"),
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({
      kind: "offline",
      notice: { key: "asset", file: "native.json", issue: { key: "assetFetch" } },
      uiDiagnostic,
    });
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      new URL("https://assets.example/native.json"),
      expect.objectContaining({ redirect: "error", credentials: "omit" }),
    );
  });

  it("reports the HTTP status and filename for the sandbox request", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("private", { status: 403 })));
    await expect(
      loadFrame(new URL("https://assets.example/?secret=hidden"), new AbortController().signal),
    ).rejects.toMatchObject({
      kind: "forbidden",
      message: "forbidden (HTTP 403)",
      notice: { key: "asset", file: "sandbox.html", issue: { key: "assetHttp", status: 403 } },
    });
  });

  it("reports malformed JSON without echoing the manifest body", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("private")));
    await expect(
      loadAssets("c", {
        base: new URL("https://assets.example/"),
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({
      kind: "protocol",
      notice: { key: "asset", file: "native.json", issue: { key: "assetJson" } },
    });
  });
});

it("validates static manifest names as asset basenames", () => {
  expect(manifest.safeParse({ "engine.js": ["native.engine.js.1234.gz"] }).success).toBe(true);
  for (const name of [".", "..", "asset/file.gz"]) {
    expect(manifest.safeParse({ "engine.js": [name] }).success).toBe(false);
  }
});
