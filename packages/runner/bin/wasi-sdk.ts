// The C++ runtime of the runner sysroot comes from wasi-sdk, whose libc++ supports exceptions.
// The release archive is not kept in Git: the first asset build downloads it, and later builds
// read the local cache.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";

import { readBody } from "../src/limits/read-body.ts";
import { readTar, type TarEntry } from "./tarball.ts";

export type Release = {
  readonly tag: string;
  readonly archive: string;
  readonly sha256: string;
};

type Fetch = typeof globalThis.fetch;

// Digest published on the release page; bump all three fields together.
export const WASI_SDK_33: Release = {
  tag: "wasi-sdk-33",
  archive: "wasi-sysroot-33.0+m.tar.gz",
  sha256: "063bc1b56582b9923e08ac9b89e58789618d851763f01530b3ff20b9e5df0ca3",
};

// Layout inside the archive: the top-level directory and the wasm32-wasip1 variant built with
// exceptions enabled.
const ROOT = "wasi-sysroot-33.0+m";
const VARIANT = "wasm32-wasip1/eh";
const HEADERS = `include/${VARIANT}/c++/v1/`;
const LIBRARIES = `lib/${VARIANT}/`;
const LIBRARY_FILES = [
  "libc++.a",
  "libc++abi.a",
  "libc++experimental.a",
  "libc++.modules.json",
  "libunwind.a",
];
// The pinned archive is 124,253,494 bytes. Leave room for release updates.
const MAX_ARCHIVE = 160 * 1024 * 1024;
const DOWNLOAD_TIMEOUT = 10 * 60_000;

export function releaseUrl(release: Release): string {
  const base = "https://github.com/WebAssembly/wasi-sdk/releases/download";
  return `${base}/${release.tag}/${encodeURIComponent(release.archive)}`;
}

/** `.cache/wasi-sdk` at the workspace root; for an installed package it sits in `node_modules/.cache`. */
export function cacheDirectory(): string {
  return path.join(import.meta.dirname, "..", "..", "..", ".cache", "wasi-sdk");
}

const digest = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

async function stored(file: string): Promise<Uint8Array | undefined> {
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The name is the pinned release archive.
    const info = await stat(file);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The name is the pinned release archive.
    return info.size > MAX_ARCHIVE ? undefined : await readFile(file);
  } catch {
    return undefined;
  }
}

/** Verifies that the pinned release archive is already cached with the expected SHA-256, without downloading. */
export async function verifyCachedArchive(
  release: Release = WASI_SDK_33,
  cache: string = cacheDirectory(),
): Promise<string> {
  const file = path.join(cache, release.archive);
  let size: number;
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The name is the pinned release archive.
    ({ size } = await stat(file));
  } catch (error) {
    throw new Error(
      `Missing cached ${release.archive} in ${cache}. Run: bun run --cwd apps/extension assets`,
      { cause: error },
    );
  }
  if (size > MAX_ARCHIVE) {
    throw new Error(`Cached ${release.archive} in ${cache} exceeds 160 MiB (${size} bytes)`);
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- The name is the pinned release archive.
  const actual = digest(await readFile(file));
  if (actual !== release.sha256) {
    throw new Error(
      `SHA-256 mismatch for cached ${release.archive} in ${cache}: expected ${release.sha256}, found ${actual}`,
    );
  }
  return file;
}

async function download(release: Release, fetcher: Fetch): Promise<Uint8Array> {
  const response = await fetcher(releaseUrl(release), {
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT),
  });
  if (!response.ok) {
    throw new Error(`Cannot download ${release.archive}: HTTP ${String(response.status)}`);
  }
  const bytes = new Uint8Array(
    await readBody(response, MAX_ARCHIVE, new Error(`${release.archive} exceeds 160 MiB`)),
  );
  const received = digest(bytes);
  if (received !== release.sha256) {
    throw new Error(
      `SHA-256 mismatch for ${release.archive}: expected ${release.sha256}, received ${received}`,
    );
  }
  return bytes;
}

async function store(cache: string, release: Release, bytes: Uint8Array): Promise<void> {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- The directory is chosen by the caller and holds only the release archive.
  await mkdir(cache, { recursive: true });
  const file = path.join(cache, release.archive);
  // A sibling file renamed into place never leaves a partially written archive behind.
  const partial = `${file}.${String(process.pid)}.part`;
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- The name is the pinned release archive.
  await writeFile(partial, bytes);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- The name is the pinned release archive.
  await rename(partial, file);
}

/** The release archive from the cache, downloaded and verified when the cache misses. */
export async function cachedArchive(
  release: Release,
  cache: string,
  fetcher: Fetch = fetch,
): Promise<Uint8Array> {
  const cached = await stored(path.join(cache, release.archive));
  if (cached !== undefined && digest(cached) === release.sha256) {
    return cached;
  }
  try {
    const bytes = await download(release, fetcher);
    await store(cache, release, bytes);
    return bytes;
  } catch (error) {
    if (cached === undefined) {
      throw error;
    }
    // A damaged copy is never used; say so when it cannot be replaced either.
    throw new Error(
      `The cached ${release.archive} in ${cache} does not match the published SHA-256 and cannot be replaced: ${
        error instanceof Error ? error.message : String(error)
      }`,
      { cause: error },
    );
  }
}

// Members keep their relative path; the C++ part moves to where the runner's compiler looks.
function relocate(member: string, data: Uint8Array): TarEntry | undefined {
  if (member.startsWith(HEADERS)) {
    return {
      name: `include/c++/v1/${member.slice(HEADERS.length)}`,
      isDirectory: false,
      data: new Uint8Array(data),
    };
  }
  const library = member.slice(LIBRARIES.length);
  return member.startsWith(LIBRARIES) && LIBRARY_FILES.includes(library)
    ? { name: `lib/wasm32-wasi/${library}`, isDirectory: false, data: new Uint8Array(data) }
    : undefined;
}

function verify(overlay: TarEntry[]): TarEntry[] {
  const names = new Set(overlay.map((entry) => entry.name));
  const required = [
    "include/c++/v1/__config_site",
    "include/c++/v1/iostream",
    ...LIBRARY_FILES.map((library) => `lib/wasm32-wasi/${library}`),
  ];
  const missing = required.filter((name) => !names.has(name));
  if (missing.length > 0) {
    throw new Error(`Unexpected layout of the wasi-sdk sysroot, missing ${missing.join(", ")}`);
  }
  return overlay;
}

/** Headers and libraries of the release that replace the C++ runtime shipped with browsercc. */
export function cppRuntime(archive: Uint8Array): TarEntry[] {
  const members = readTar(gunzipSync(archive));
  const overlay = members.flatMap((entry): TarEntry[] => {
    const member = entry.name.slice(ROOT.length + 1);
    if (entry.isDirectory || !entry.name.startsWith(`${ROOT}/`)) {
      return [];
    }
    const relocated = relocate(member, entry.data);
    return relocated === undefined ? [] : [relocated];
  });
  return verify(overlay);
}
