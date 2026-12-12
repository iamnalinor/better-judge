import { isProviderError, providerError } from "@better-judge/contract";

import { readBody } from "../limits/read-body.ts";
import {
  assetGroup,
  type Assets,
  manifest,
  MAX_ASSET,
  MAX_COMPRESSED_BUNDLE,
  MAX_EXPANDED_ASSET,
  MAX_EXPANDED_BUNDLE,
  MAX_MANIFEST,
  requiredAssets,
} from "../protocol.ts";

function httpFailure(status: number) {
  switch (status) {
    case 401:
    case 403: {
      return { kind: "forbidden", retryable: false } as const;
    }
    case 404:
    case 410: {
      return { kind: "notFound", retryable: false } as const;
    }
    case 408: {
      return { kind: "timeout", retryable: true } as const;
    }
    case 429: {
      return { kind: "rateLimited", retryable: true } as const;
    }
    default: {
      return status >= 500
        ? ({ kind: "offline", retryable: true } as const)
        : ({ kind: "protocol", retryable: false } as const);
    }
  }
}
function transportFailure(error: unknown, signal: AbortSignal) {
  signal.throwIfAborted();
  return providerError({ kind: "offline", retryable: true }, error, {
    reason: "runner-asset-transport",
    userMessage: "Не удалось загрузить среду запуска. Попробуй ещё раз",
  });
}
function invalidAsset(reason: string, cause: unknown) {
  return providerError({ kind: "protocol", retryable: false }, cause, { reason });
}
async function fetchAsset(url: URL, signal: AbortSignal): Promise<Response> {
  try {
    return await fetch(url, {
      signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
    });
  } catch (error) {
    throw transportFailure(error, signal);
  }
}
type Source = { base: URL; signal: AbortSignal };

async function download(
  { base, signal }: Source,
  file: string,
  limit: number,
): Promise<ArrayBuffer> {
  const response = await fetchAsset(new URL(file, base), signal);
  if (!response.ok) {
    try {
      await response.body?.cancel();
    } catch {
      // Preserve the HTTP status even when the response stream has already errored.
    }
    throw providerError(httpFailure(response.status), file, { httpStatus: response.status });
  }
  try {
    return await readBody(response, limit, invalidAsset("runner-asset-size", file));
  } catch (error) {
    if (isProviderError(error)) {
      throw error;
    }
    throw transportFailure(error, signal);
  }
}
export async function loadFrame(base: URL, signal: AbortSignal): Promise<string | URL> {
  const url = new URL("sandbox.html", base);
  // MV3 sandbox pages are packaged with the host and must load by their declared URL.
  const isPackaged =
    (url.protocol === "chrome-extension:" || url.protocol === "moz-extension:") &&
    url.protocol === location.protocol &&
    url.host === location.host;
  return isPackaged
    ? url
    : new TextDecoder().decode(await download({ base, signal }, "sandbox.html", MAX_ASSET));
}

async function downloadParts(parts: string[], source: Source, limit: number) {
  const chunks: ArrayBuffer[] = [];
  let size = 0;
  for (const file of parts) {
    const chunk = await download(source, file, Math.min(MAX_ASSET, limit - size));
    size += chunk.byteLength;
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", chunk));
    const hash = Array.from(digest.subarray(0, 8), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    if (!file.endsWith(`.${hash}.gz`)) {
      throw invalidAsset("runner-asset-checksum", file);
    }
    chunks.push(chunk);
  }
  return new Blob(chunks);
}
async function unpack(packed: Blob, signal: AbortSignal, limit: number): Promise<ArrayBuffer> {
  try {
    const expanded = packed.stream().pipeThrough(new DecompressionStream("gzip"), { signal });
    return await readBody(
      new Response(expanded),
      Math.min(MAX_EXPANDED_ASSET, limit),
      invalidAsset("runner-asset-size", undefined),
    );
  } catch (error) {
    signal.throwIfAborted();
    if (isProviderError(error)) {
      throw error;
    }
    throw invalidAsset("runner-asset-gzip", error);
  }
}
function parseManifest(data: ArrayBuffer, group: keyof typeof requiredAssets) {
  try {
    const files = manifest.parse(JSON.parse(new TextDecoder().decode(data)));
    const missing = requiredAssets[group].filter((name) => !Object.hasOwn(files, name));
    if (missing.length > 0) {
      throw new Error(`Missing manifest assets: ${missing.join(", ")}`);
    }
    return files;
  } catch (error) {
    throw invalidAsset("runner-asset-manifest", error);
  }
}
export async function loadAssets(family: string, base: URL, signal: AbortSignal): Promise<Assets> {
  const group = assetGroup(family);
  const source = { base, signal };
  const data = await download(source, `${group}.json`, MAX_MANIFEST);
  const files = parseManifest(data, group);
  let compressed = MAX_COMPRESSED_BUNDLE;
  let expanded = MAX_EXPANDED_BUNDLE;
  const assets: Assets = {};
  for (const [name, parts] of Object.entries(files)) {
    const packed = await downloadParts(parts, source, compressed);
    compressed -= packed.size;
    const bytes = await unpack(packed, signal, expanded);
    expanded -= bytes.byteLength;
    assets[name] = bytes;
  }
  return assets;
}
