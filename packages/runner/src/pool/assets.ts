import { providerError } from "@better-judge/contract";

import { assetGroup, type Assets, manifest, MAX_ASSET, requiredAssets } from "../protocol.ts";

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
async function readChunk(
  reader: ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>,
  signal: AbortSignal,
) {
  try {
    return await reader.read();
  } catch (error) {
    throw transportFailure(error, signal);
  }
}
async function readBody(
  reader: ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>,
  file: string,
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await readChunk(reader, signal);
    if (done) {
      return await new Blob(chunks).arrayBuffer();
    }
    size += value.byteLength;
    if (size > MAX_ASSET) {
      throw invalidAsset("runner-asset-size", file);
    }
    chunks.push(value);
  }
}
async function download(base: URL, file: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetchAsset(new URL(file, base), signal);
  const reader = response.body?.getReader();
  try {
    if (!response.ok) {
      throw providerError(httpFailure(response.status), file, { httpStatus: response.status });
    }
    if (Number(response.headers.get("Content-Length")) > MAX_ASSET) {
      throw invalidAsset("runner-asset-size", file);
    }
    return reader === undefined ? new ArrayBuffer(0) : await readBody(reader, file, signal);
  } finally {
    try {
      await reader?.cancel();
    } catch {
      // Preserve the original failure when the stream has already errored.
    }
  }
}
async function unpack(parts: string[], base: URL, signal: AbortSignal): Promise<ArrayBuffer> {
  const chunks: ArrayBuffer[] = [];
  for (const file of parts) {
    const chunk = await download(base, file, signal);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", chunk));
    const hash = Array.from(digest.subarray(0, 8), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    if (!file.endsWith(`.${hash}.gz`)) {
      throw invalidAsset("runner-asset-checksum", file);
    }
    chunks.push(chunk);
  }
  try {
    return await new Response(
      new Blob(chunks).stream().pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer();
  } catch (error) {
    throw invalidAsset("runner-asset-gzip", error);
  }
}
export async function loadAssets(family: string, base: URL, signal: AbortSignal): Promise<Assets> {
  const group = assetGroup(family);
  const data = await download(base, `${group}.json`, signal);
  let files: Record<string, string[]>;
  try {
    files = manifest.parse(JSON.parse(new TextDecoder().decode(data)));
    const missing = requiredAssets[group].filter((name) => !Object.hasOwn(files, name));
    if (missing.length > 0) {
      throw new Error(`Missing manifest assets: ${missing.join(", ")}`);
    }
  } catch (error) {
    throw invalidAsset("runner-asset-manifest", error);
  }
  const assets: Assets = {};
  for (const [name, parts] of Object.entries(files)) {
    assets[name] = await unpack(parts, base, signal);
  }
  return assets;
}
