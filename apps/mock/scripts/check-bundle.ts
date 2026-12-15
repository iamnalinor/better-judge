import { readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

type ManifestChunk = {
  readonly file: string;
  readonly src?: string;
  readonly isEntry?: boolean;
  readonly imports?: readonly string[];
  readonly dynamicImports?: readonly string[];
};

const DIST_DIR = path.resolve(import.meta.dirname, "../dist");
const MANIFEST_PATH = path.resolve(DIST_DIR, ".vite/manifest.json");
const ENTRY_KEY = "index.html";

// Measured entry baseline: ~558 KiB raw, ~177 KiB gzip; budget allows ~15% headroom.
const MAX_ENTRY_RAW_BYTES = 640 * 1024;
const MAX_ENTRY_GZIP_BYTES = 205 * 1024;

const FORBIDDEN_STATIC_MARKERS = ["monaco-editor", "MonacoEnvironment", "KaTeX", "katex"] as const;

const isManifestChunk = (value: unknown): value is ManifestChunk =>
  typeof value === "object" && value !== null && "file" in value && typeof value.file === "string";

const parseManifest = (): Record<string, ManifestChunk> => {
  const raw = readFileSync(MANIFEST_PATH, "utf8");
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Invalid Vite manifest shape at ${MANIFEST_PATH}`);
  }
  const out: Record<string, ManifestChunk> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (isManifestChunk(value)) {
      out[key] = value;
    }
  }
  return out;
};

const enqueueImports = (chunk: ManifestChunk, queue: string[]): void => {
  const deps = chunk.imports ?? [];
  for (const dep of deps) {
    queue.push(dep);
  }
};

const collectStaticClosure = (
  manifest: Record<string, ManifestChunk>,
  rootKey: string,
): { readonly keys: readonly string[]; readonly chunks: readonly ManifestChunk[] } => {
  const visited = new Set<string>();
  const queue = [rootKey];
  const chunks: ManifestChunk[] = [];

  while (queue.length > 0) {
    const key = queue.shift();
    if (key === undefined || visited.has(key)) {
      continue;
    }
    visited.add(key);
    const chunk = manifest[key];
    if (chunk === undefined) {
      throw new Error(`Missing static import key "${key}" in manifest`);
    }
    chunks.push(chunk);
    enqueueImports(chunk, queue);
  }

  return { keys: [...visited], chunks };
};

const readDistAsset = (relativeFile: string): Buffer =>
  readFileSync(path.resolve(DIST_DIR, relativeFile));

const assertChunkContentClean = (file: string, text: string): void => {
  for (const marker of FORBIDDEN_STATIC_MARKERS) {
    if (text.includes(marker)) {
      throw new Error(`Forbidden marker "${marker}" found in static entry chunk ${file}`);
    }
  }
};

const measureAndVerifyStaticChunks = (
  chunks: readonly ManifestChunk[],
  keys: readonly string[],
): { readonly rawBytes: number; readonly gzipBytes: number } => {
  for (const key of keys) {
    if (key.includes("monaco") || key.includes("katex")) {
      throw new Error(`Forbidden library found in static entry import graph: ${key}`);
    }
  }

  let rawBytes = 0;
  let gzipBytes = 0;
  for (const chunk of chunks) {
    if (!chunk.file.endsWith(".js")) {
      continue;
    }
    const content = readDistAsset(chunk.file);
    rawBytes += content.byteLength;
    gzipBytes += gzipSync(content).byteLength;
    assertChunkContentClean(chunk.file, content.toString("utf8"));
  }
  return { rawBytes, gzipBytes };
};

const assertLazyChunksValid = (
  manifest: Record<string, ManifestChunk>,
  staticFiles: ReadonlySet<string>,
): void => {
  const lazyJsChunks = Object.values(manifest).filter(
    (chunk) => chunk.file.endsWith(".js") && !staticFiles.has(chunk.file),
  );
  const katexChunks = lazyJsChunks.filter((chunk) =>
    readDistAsset(chunk.file).toString("utf8").includes("KaTeX"),
  );
  const nonWorkspaceKatex = katexChunks.filter(
    (chunk) =>
      !chunk.file.includes("katex") &&
      !chunk.file.includes("workspace") &&
      !chunk.file.includes("statement"),
  );
  if (katexChunks.length === 0 || nonWorkspaceKatex.length > 0) {
    const names = katexChunks.map((c) => c.file).join(", ");
    throw new Error(
      `Expected KaTeX only in lazy katex/workspace/statement chunks, found: ${katexChunks.length > 0 ? names : "none"}`,
    );
  }
  const hasMonacoChunk = lazyJsChunks.some(
    (chunk) =>
      chunk.file.includes("monaco") ||
      readDistAsset(chunk.file).toString("utf8").includes("MonacoEnvironment"),
  );
  if (!hasMonacoChunk) {
    throw new Error("Expected Monaco editor to live in a lazy chunk, found none");
  }
};

const main = (): void => {
  const manifest = parseManifest();
  const entry = manifest[ENTRY_KEY];
  if (entry?.isEntry !== true) {
    throw new Error(`Expected entry chunk "${ENTRY_KEY}" in ${MANIFEST_PATH}`);
  }

  const { keys, chunks } = collectStaticClosure(manifest, ENTRY_KEY);
  const staticFiles = new Set(chunks.map((c) => c.file));
  const { rawBytes, gzipBytes } = measureAndVerifyStaticChunks(chunks, keys);
  assertLazyChunksValid(manifest, staticFiles);

  console.info(
    `[check-bundle] entry static closure: ${(rawBytes / 1024).toFixed(1)} KiB raw, ${(gzipBytes / 1024).toFixed(1)} KiB gzip across ${chunks.length} chunk(s)`,
  );

  if (rawBytes > MAX_ENTRY_RAW_BYTES) {
    throw new Error(`Entry static JS raw size ${rawBytes} exceeds budget ${MAX_ENTRY_RAW_BYTES}`);
  }
  if (gzipBytes > MAX_ENTRY_GZIP_BYTES) {
    throw new Error(
      `Entry static JS gzip size ${gzipBytes} exceeds budget ${MAX_ENTRY_GZIP_BYTES}`,
    );
  }
};

main();
