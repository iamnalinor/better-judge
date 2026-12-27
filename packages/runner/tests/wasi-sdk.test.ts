import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, type Mock, vi } from "vitest";

import { type TarEntry, writeTar } from "../bin/tarball.ts";
import {
  cachedArchive,
  cacheDirectory,
  cppRuntime,
  releaseUrl,
  verifyCachedArchive,
  WASI_SDK_33,
} from "../bin/wasi-sdk.ts";

const ROOT = "wasi-sysroot-33.0+m";
const EH = "wasm32-wasip1/eh";
const LIBRARIES = [
  "libc++.a",
  "libc++abi.a",
  "libc++experimental.a",
  "libc++.modules.json",
  "libunwind.a",
];
const file = (name: string, text: string): TarEntry => ({
  name,
  isDirectory: false,
  data: Buffer.from(text),
});
const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const release = (bytes: Uint8Array) => ({
  tag: WASI_SDK_33.tag,
  archive: WASI_SDK_33.archive,
  sha256: sha256(bytes),
});
// The members of the release archive that matter, next to ones that must stay behind.
const archive = (members: TarEntry[]): Uint8Array =>
  gzipSync(
    writeTar([
      file(`${ROOT}/VERSION`, "33.0+m"),
      file(`${ROOT}/include/${EH}/c++/v1/__config_site`, "exceptions"),
      file(`${ROOT}/include/${EH}/c++/v1/iostream`, "iostream"),
      file(`${ROOT}/include/${EH}/c++/v1/__algorithm/algorithm.h`, "algorithm"),
      file(`${ROOT}/include/wasm32-wasip1/noeh/c++/v1/__config_site`, "no exceptions"),
      file(`${ROOT}/lib/wasm32-wasip1/eh/libc.a`, "not ours to take"),
      ...members,
    ]),
  );
const withLibraries = (): Uint8Array =>
  archive(LIBRARIES.map((name) => file(`${ROOT}/lib/${EH}/${name}`, `eh ${name}`)));
type Fetch = typeof globalThis.fetch;
const serves = (bytes: Uint8Array): Mock<Fetch> => {
  const body = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  body.set(bytes);
  // eslint-disable-next-line @typescript-eslint/require-await -- The stub answers without waiting.
  return vi.fn(async () => new Response(body));
};
const offline = (): Fetch =>
  // eslint-disable-next-line @typescript-eslint/promise-function-async -- The stub fails at once.
  vi.fn((): Promise<Response> => {
    throw new Error("getaddrinfo ENOTFOUND github.com");
  });
// eslint-disable-next-line @typescript-eslint/require-await -- The stub answers without waiting.
const unavailable = (): Fetch => vi.fn(async () => new Response(null, { status: 503 }));
const byName = (left: TarEntry, right: TarEntry): number => left.name.localeCompare(right.name);
const view = (entry: TarEntry) => ({
  name: entry.name,
  isDirectory: entry.isDirectory,
  data: Buffer.from(entry.data).toString(),
});
const cached = async (directory: string): Promise<Uint8Array> =>
  new Uint8Array(
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The directory was created by the test.
    await readFile(path.join(directory, WASI_SDK_33.archive)),
  );

describe("wasi-sdk release", () => {
  it("pins the official archive and its published digest", () => {
    expect(releaseUrl(WASI_SDK_33)).toBe(
      "https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-33/wasi-sysroot-33.0%2Bm.tar.gz",
    );
    expect(WASI_SDK_33.sha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(cacheDirectory().endsWith(path.join(".cache", "wasi-sdk"))).toBe(true);
  });
});

describe("cached release archive", () => {
  const directories: string[] = [];
  afterEach(async () => {
    for (const directory of directories.splice(0)) {
      await rm(directory, { recursive: true, force: true });
    }
  });
  async function cache(): Promise<string> {
    const directory = await mkdtemp(path.join(tmpdir(), "better-judge-wasi-"));
    directories.push(directory);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The directory was created by the test.
    await mkdir(directory, { recursive: true });
    return directory;
  }
  it("downloads into an empty cache once", async () => {
    const directory = await cache();
    const bytes = new Uint8Array(Buffer.alloc(2048, 7));
    const fetcher = serves(bytes);
    const pinned = release(bytes);
    const same = (received: Uint8Array): void => {
      expect(Buffer.from(received).equals(Buffer.from(bytes))).toBe(true);
    };
    same(await cachedArchive(pinned, directory, fetcher));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toBe(releaseUrl(pinned));
    same(await cached(directory));
    same(await cachedArchive(pinned, directory, fetcher));
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it.each([true, false])(
    "stops oversized release streams (Content-Length: %s)",
    async (hasLength) => {
      const directory = await cache();
      const block = new Uint8Array(1024 * 1024);
      const cancel = vi.fn();
      let reads = 0;
      const stream = new ReadableStream(
        {
          pull(controller) {
            reads++;
            if (reads <= 161) {
              controller.enqueue(block);
            } else {
              controller.close();
            }
          },
          cancel,
        },
        { highWaterMark: 0 },
      );
      const headers = hasLength ? { "Content-Length": String(161 * block.length) } : {};
      const fetcher = vi.fn<Fetch>().mockResolvedValue(new Response(stream, { headers }));
      await expect(cachedArchive(WASI_SDK_33, directory, fetcher)).rejects.toThrow(
        "exceeds 160 MiB",
      );
      expect(reads).toBe(hasLength ? 0 : 161);
      expect(cancel).toHaveBeenCalledOnce();
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- The directory was created by the test.
      expect(await readdir(directory)).toEqual([]);
    },
  );
  it("downloads again when the cached archive is damaged", async () => {
    const directory = await cache();
    const bytes = new Uint8Array(Buffer.alloc(2048, 7));
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The directory was created by the test.
    await writeFile(path.join(directory, WASI_SDK_33.archive), Buffer.alloc(10, 7));
    const fetcher = serves(bytes);
    const received = await cachedArchive(release(bytes), directory, fetcher);
    expect(Buffer.from(received).equals(Buffer.from(bytes))).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(Buffer.from(await cached(directory)).equals(Buffer.from(bytes))).toBe(true);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The directory was created by the test.
    expect(await readdir(directory)).toEqual([WASI_SDK_33.archive]);
  });
  it("refuses a download with another digest and caches nothing", async () => {
    const directory = await cache();
    const served = new Uint8Array(Buffer.alloc(2048, 7));
    const fetcher = serves(served);
    const pinned = release(new Uint8Array(Buffer.alloc(2048, 9)));
    const received = sha256(served);
    await expect(cachedArchive(pinned, directory, fetcher)).rejects.toThrow(
      `SHA-256 mismatch for ${WASI_SDK_33.archive}: expected ${pinned.sha256}, received ${received}`,
    );
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The directory was created by the test.
    expect(await readdir(directory)).toEqual([]);
  });
  it("reports HTTP failures and damaged caches it cannot replace", async () => {
    const directory = await cache();
    const pinned = release(new Uint8Array(8));
    await expect(cachedArchive(pinned, directory, offline())).rejects.toThrow(
      "getaddrinfo ENOTFOUND github.com",
    );
    await expect(cachedArchive(pinned, directory, unavailable())).rejects.toThrow(
      `Cannot download ${WASI_SDK_33.archive}: HTTP 503`,
    );
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The directory was created by the test.
    await writeFile(path.join(directory, WASI_SDK_33.archive), Buffer.alloc(10, 7));
    const attempt = cachedArchive(pinned, directory, offline());
    await expect(attempt).rejects.toThrow(`The cached ${WASI_SDK_33.archive} in `);
    await expect(attempt).rejects.toThrow(
      "does not match the published SHA-256 and cannot be replaced: getaddrinfo ENOTFOUND github.com",
    );
  });
  it("verifies only the pinned archive offline and ignores older cache files", async () => {
    const directory = await cache();
    const bytes = new Uint8Array(Buffer.alloc(2048, 7));
    const pinned = release(bytes);
    const target = path.join(directory, pinned.archive);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The directory was created by the test.
    await writeFile(path.join(directory, "wasi-sysroot-32.0.tar.gz"), "stale");
    await expect(verifyCachedArchive(pinned, directory)).rejects.toThrow(
      `Missing cached ${pinned.archive}`,
    );
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The directory was created by the test.
    await writeFile(target, "corrupted");
    await expect(verifyCachedArchive(pinned, directory)).rejects.toThrow(
      `SHA-256 mismatch for cached ${pinned.archive}`,
    );
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The directory was created by the test.
    await writeFile(target, bytes);
    await expect(verifyCachedArchive(pinned, directory)).resolves.toBe(target);
  });
});

describe("C++ runtime of the release", () => {
  it("takes only the headers and libraries built with exceptions", () => {
    expect(
      cppRuntime(withLibraries())
        .toSorted(byName)
        .map((entry) => view(entry)),
    ).toEqual(
      [
        file("include/c++/v1/__algorithm/algorithm.h", "algorithm"),
        file("include/c++/v1/__config_site", "exceptions"),
        file("include/c++/v1/iostream", "iostream"),
        ...LIBRARIES.map((name) => file(`lib/wasm32-wasi/${name}`, `eh ${name}`)),
      ]
        .toSorted(byName)
        .map((entry) => view(entry)),
    );
  });
  it("rejects an archive with an unexpected layout", () => {
    expect(() => cppRuntime(archive([]))).toThrow(
      "Unexpected layout of the wasi-sdk sysroot, missing lib/wasm32-wasi/libc++.a, lib/wasm32-wasi/libc++abi.a, lib/wasm32-wasi/libc++experimental.a, lib/wasm32-wasi/libc++.modules.json, lib/wasm32-wasi/libunwind.a",
    );
  });
});
