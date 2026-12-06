import { providerError } from "@better-judge/contract";

import { assetGroup, type Assets, manifest, MAX_ASSET } from "../protocol.ts";

async function download(base: URL, file: string, signal: AbortSignal): Promise<Response> {
  const response = await fetch(new URL(file, base), {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
  });
  if (!response.ok) {
    throw providerError({ kind: "offline", retryable: true }, file, {
      httpStatus: response.status,
    });
  }
  return response;
}
async function unpack(parts: string[], base: URL, signal: AbortSignal): Promise<ArrayBuffer> {
  const chunks: ArrayBuffer[] = [];
  for (const file of parts) {
    const response = await download(base, file, signal);
    const chunk = await response.arrayBuffer();
    if (chunk.byteLength > MAX_ASSET) {
      throw new Error("Oversized runner asset");
    }
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", chunk));
    const hash = Array.from(digest.subarray(0, 8), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    if (!file.endsWith(`.${hash}.gz`)) {
      throw new Error(`Asset checksum mismatch: ${file}`);
    }
    chunks.push(chunk);
  }
  return await new Response(
    new Blob(chunks).stream().pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();
}
export async function loadAssets(family: string, base: URL, signal: AbortSignal): Promise<Assets> {
  const response = await download(base, `${assetGroup(family)}.json`, signal);
  const files = manifest.parse(await response.json());
  const assets: Assets = {};
  for (const [name, parts] of Object.entries(files)) {
    assets[name] = await unpack(parts, base, signal);
  }
  return assets;
}
