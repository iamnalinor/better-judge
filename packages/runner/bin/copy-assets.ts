#!/usr/bin/env bun
import Clang from "browsercc/dist/clang.js";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import {
  MAX_ASSET,
  MAX_COMPRESSED_BUNDLE,
  MAX_EXPANDED_ASSET,
  MAX_EXPANDED_BUNDLE,
  MAX_MANIFEST,
} from "../src/protocol.ts";
import { publish } from "./publish.ts";
import { mergeSysroot, readTar, writeTar } from "./tarball.ts";
import {
  cachedArchive,
  cacheDirectory,
  cppRuntime,
  verifyCachedArchive,
  WASI_SDK_33,
} from "./wasi-sdk.ts";

const resolvePackage = createRequire(import.meta.url).resolve;
const nativeDir = path.dirname(resolvePackage("browsercc"));
const pythonDir = path.dirname(resolvePackage("pyodide/package.json"));
// The C++ part of browsercc's sysroot gives way to the wasi-sdk runtime that supports exceptions.
// The first build downloads the release archive into the cache; later builds need no network.
async function sysroot(browsercc: Uint8Array): Promise<Uint8Array> {
  const archive = await cachedArchive(WASI_SDK_33, cacheDirectory());
  return writeTar(mergeSysroot(readTar(browsercc), cppRuntime(archive)));
}
function runnerEntry(relativePath: string): URL {
  const packaged = new URL(`../runner/${relativePath}.js`, import.meta.url);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Only packaged filenames are checked under the package directory.
  return existsSync(packaged) ? packaged : new URL(`../src/${relativePath}.ts`, import.meta.url);
}

// Every engine runs in a separate worker global, before Zod can probe Function().
const engineBanner = "globalThis.__zod_globalConfig = { jitless: true };";

function build(entry: URL, banner?: string): Buffer {
  return execFileSync(
    process.execPath,
    [
      "build",
      fileURLToPath(entry),
      "--format=iife",
      "--target=browser",
      "--minify",
      "--define=import.meta.url=self.location.href",
      "--external=module",
      "--external=fs",
      "--external=path",
      "--external=url",
      ...(banner === undefined ? [] : [`--banner=${banner}`]),
    ],
    { maxBuffer: 10 * 1024 * 1024 },
  );
}
async function memoryObject(): Promise<Uint8Array> {
  const clang = await Clang({
    print: () => undefined,
    printErr: (line: string) => process.stderr.write(`${line}\n`),
  });
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Only packaged filenames are read or written under the selected output directory.
  clang.FS.writeFile("memory.c", await readFile(new URL("memory.c", import.meta.url), "utf8"));
  if (
    clang.callMain([
      "-cc1",
      "-triple",
      "wasm32-unknown-wasi",
      "-emit-obj",
      "-x",
      "c",
      "memory.c",
      "-o",
      "memory.o",
    ]) !== 0
  ) {
    throw new Error("Cannot compile allocation monitor");
  }
  return clang.FS.readFile("memory.o");
}
async function writeChunks(dir: string, prefix: string, packed: Uint8Array): Promise<string[]> {
  const parts: string[] = [];
  for (let pos = 0; pos < packed.length; pos += MAX_ASSET) {
    const part = packed.subarray(pos, pos + MAX_ASSET);
    const hash = createHash("sha256").update(part).digest("hex").slice(0, 16);
    const filename = `${prefix}.${hash}.gz`;
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Only packaged filenames are read or written under the selected output directory.
    await writeFile(path.join(dir, filename), part);
    parts.push(filename);
  }
  return parts;
}
async function packGroup(
  dir: string,
  group: string,
  files: Record<string, Uint8Array>,
): Promise<void> {
  const manifest: Record<string, string[]> = {};
  let expanded = 0;
  let compressed = 0;
  for (const [name, bytes] of Object.entries(files)) {
    expanded += bytes.length;
    if (bytes.length > MAX_EXPANDED_ASSET || expanded > MAX_EXPANDED_BUNDLE) {
      throw new Error(`Oversized expanded runner assets: ${group}/${name}`);
    }
    const packed = gzipSync(bytes, { level: 9 });
    compressed += packed.length;
    if (compressed > MAX_COMPRESSED_BUNDLE) {
      throw new Error(`Oversized compressed bundle: ${group}`);
    }
    manifest[name] = await writeChunks(dir, `${group}.${name}`, packed);
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Only packaged filenames are read or written under the selected output directory.
  await writeFile(path.join(dir, `${group}.json`), JSON.stringify(manifest));
}
async function assets(directory: string, names: string[]): Promise<Record<string, Uint8Array>> {
  return Object.fromEntries(
    await Promise.all(
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Only packaged filenames are read or written under the selected output directory.
      names.map(async (name) => [name, await readFile(path.join(directory, name))] as const),
    ),
  );
}
async function nativeAssets(): Promise<Record<string, Uint8Array>> {
  // The extension reviews browsercc separately from wasi-sdk: it supplies both binaries and the base sysroot.
  const native = await assets(nativeDir, ["clang.wasm", "lld.wasm", "sysroot.tar"]);
  const browsercc = native["sysroot.tar"];
  if (browsercc === undefined) {
    throw new Error("browsercc ships no sysroot");
  }
  return {
    ...native,
    "sysroot.tar": await sysroot(browsercc),
    "memory.o": await memoryObject(),
    "engine.js": build(runnerEntry("engine/native"), engineBanner),
  };
}
async function writeFrame(dir: string): Promise<void> {
  const frame = build(runnerEntry("pool/frame")).toString();
  const hash = createHash("sha256").update(frame).digest("base64");
  const policy = `default-src 'none'; script-src 'sha256-${hash}' 'wasm-unsafe-eval'; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'`;
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Only packaged filenames are read or written under the selected output directory.
  await writeFile(
    path.join(dir, "sandbox.html"),
    `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><script>${frame}</script>`,
  );
}
async function copyAssets(dir: string): Promise<void> {
  await writeFrame(dir);
  await packGroup(dir, "native", await nativeAssets());
  // The Pyodide WASM includes libbzip2 and CPython's HACL* modules. When changing the runtime,
  // review those notices with the other Python entries in apps/extension/scripts/collect-licenses.ts.
  const python = await assets(pythonDir, [
    "pyodide.asm.wasm",
    "pyodide-lock.json",
    "python_stdlib.zip",
  ]);
  const glue = await assets(pythonDir, ["pyodide.asm.js", "pyodide.js"]);
  const adapter = `const loadPyodideRuntime=globalThis.loadPyodide;
 function configurePythonMemory(wasmMemory){const factory=_createPyodideModule;_createPyodideModule=(settings)=>factory({...settings,wasmMemory});}`;
  const script = Buffer.concat([
    glue["pyodide.asm.js"] ?? Buffer.alloc(0),
    Buffer.from("\n"),
    glue["pyodide.js"] ?? Buffer.alloc(0),
    Buffer.from(`\n${adapter}\n`),
    build(runnerEntry("engine/python"), engineBanner),
  ]);
  await packGroup(dir, "python", { ...python, "engine.js": script });
  for (const name of ["sandbox.html", "native.json", "python.json"]) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Only packaged filenames are read or written under the selected output directory.
    const info = await stat(path.join(dir, name));
    if (info.size > (name === "sandbox.html" ? MAX_ASSET : MAX_MANIFEST)) {
      throw new Error("Oversized bootstrap file");
    }
  }
}
const [action, destination] = process.argv.slice(2);
if (action === "verify-sdk") {
  const cache =
    destination === undefined || destination === "" ? cacheDirectory() : path.resolve(destination);
  const file = await verifyCachedArchive(WASI_SDK_33, cache);
  process.stdout.write(`${path.relative(process.cwd(), file)}\n`);
} else if (action === "copy-assets" && destination !== undefined && destination !== "") {
  await publish(path.resolve(destination), copyAssets);
} else {
  throw new Error("Usage: better-judge-runner <copy-assets <dir> | verify-sdk [cache-dir]>");
}
