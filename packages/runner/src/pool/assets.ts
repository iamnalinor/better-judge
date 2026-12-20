import {
  diagnosticErrorText,
  isProviderError,
  providerError,
  redactDiagnosticSecrets,
} from "@better-judge/contract";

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
function transportFailure(
  error: unknown,
  signal: AbortSignal,
  { file, status }: { file: string; status?: number },
) {
  signal.throwIfAborted();
  const reason =
    error instanceof Error && error.message !== "" ? error.message : diagnosticErrorText(error);
  const diagnostic = reason === undefined ? "" : ` (${redactDiagnosticSecrets(reason)})`;
  const detail =
    status === undefined ? "сбой запроса файла" : `сбой чтения ответа (HTTP ${String(status)})`;
  return providerError({ kind: "offline", retryable: true }, error, {
    code: "runner-asset",
    reason: "runner-asset-transport",
    userMessage: `"${file}" — ${detail}${diagnostic}`,
  });
}
function invalidAsset(
  reason: string,
  { file, detail }: { file: string; detail: string },
  cause: unknown = file,
) {
  return providerError({ kind: "protocol", retryable: false }, cause, {
    code: "runner-asset",
    reason,
    userMessage: `"${file}" — ${detail}`,
  });
}
/** Receives the size of each chunk of a toolchain part as it arrives. */
type OnBytes = (bytes: number) => void;
type Source = { base: URL; signal: AbortSignal; onBytes?: OnBytes };

const counted = (response: Response, onBytes: OnBytes | undefined): Response =>
  onBytes === undefined || response.body === null
    ? response
    : new Response(
        response.body.pipeThrough(
          new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
            transform: (chunk, controller) => {
              onBytes(chunk.byteLength);
              controller.enqueue(chunk);
            },
          }),
        ),
        { status: response.status, headers: response.headers },
      );

async function fetchAsset({ base, signal }: Source, file: string): Promise<Response> {
  try {
    return await fetch(new URL(file, base), {
      signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
    });
  } catch (error) {
    throw transportFailure(error, signal, { file });
  }
}

async function download(source: Source, file: string, limit: number): Promise<ArrayBuffer> {
  const response = await fetchAsset(source, file);
  if (!response.ok) {
    try {
      await response.body?.cancel();
    } catch {
      // Preserve the HTTP status even when the response stream has already errored.
    }
    throw providerError(httpFailure(response.status), file, {
      code: "runner-asset",
      httpStatus: response.status,
      userMessage: `"${file}" — запрос файла завершился с HTTP ${String(response.status)}`,
    });
  }
  try {
    return await readBody(
      counted(response, source.onBytes),
      limit,
      invalidAsset("runner-asset-size", {
        file,
        detail: `при чтении превышен допустимый размер файла (HTTP ${String(response.status)})`,
      }),
    );
  } catch (error) {
    if (isProviderError(error)) {
      throw error;
    }
    throw transportFailure(error, source.signal, { file, status: response.status });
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
      throw invalidAsset("runner-asset-checksum", {
        file,
        detail: "контрольная сумма SHA-256 не совпала",
      });
    }
    chunks.push(chunk);
  }
  return new Blob(chunks);
}
async function unpack(
  packed: Blob,
  signal: AbortSignal,
  { limit, file }: { limit: number; file: string },
): Promise<ArrayBuffer> {
  try {
    const expanded = packed.stream().pipeThrough(new DecompressionStream("gzip"), { signal });
    return await readBody(
      new Response(expanded),
      Math.min(MAX_EXPANDED_ASSET, limit),
      invalidAsset("runner-asset-size", {
        file,
        detail: "при распаковке превышен допустимый размер",
      }),
    );
  } catch (error) {
    signal.throwIfAborted();
    if (isProviderError(error)) {
      throw error;
    }
    throw invalidAsset("runner-asset-gzip", { file, detail: "не удалось распаковать gzip" }, error);
  }
}
function parseManifest(data: ArrayBuffer, group: keyof typeof requiredAssets) {
  const file = `${group}.json`;
  let decoded: unknown;
  try {
    decoded = JSON.parse(new TextDecoder().decode(data));
  } catch (error) {
    throw invalidAsset(
      "runner-asset-manifest",
      { file, detail: "некорректный JSON при чтении списка файлов" },
      error,
    );
  }
  const parsed = manifest.safeParse(decoded);
  if (!parsed.success) {
    throw invalidAsset(
      "runner-asset-manifest",
      { file, detail: "некорректный формат списка файлов" },
      parsed.error,
    );
  }
  const missing = requiredAssets[group].filter((name) => !Object.hasOwn(parsed.data, name));
  if (missing.length > 0) {
    throw invalidAsset("runner-asset-manifest", {
      file,
      detail: `в списке отсутствуют обязательные файлы (${missing.join(", ")})`,
    });
  }
  return parsed.data;
}
/** `onBytes` counts the compressed toolchain parts, not the manifest. */
export async function loadAssets(family: string, source: Source): Promise<Assets> {
  const group = assetGroup(family);
  const { base, signal } = source;
  const data = await download({ base, signal }, `${group}.json`, MAX_MANIFEST);
  const files = parseManifest(data, group);
  let compressed = MAX_COMPRESSED_BUNDLE;
  let expanded = MAX_EXPANDED_BUNDLE;
  const assets: Assets = {};
  for (const [name, parts] of Object.entries(files)) {
    const packed = await downloadParts(parts, source, compressed);
    compressed -= packed.size;
    const bytes = await unpack(packed, signal, { limit: expanded, file: name });
    expanded -= bytes.byteLength;
    assets[name] = bytes;
  }
  return assets;
}
