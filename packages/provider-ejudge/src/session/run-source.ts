import {
  type HttpResponse,
  isProviderError,
  type ProviderError,
  providerFailureForUi,
  type RunDetails,
  type RunId,
} from "@better-judge/contract";

import { checkStatus, type Client } from "../client/ejudge-client.ts";
import { checkDownloadJson, checkLoginPage } from "../client/envelope.ts";
import { malformed, mediaType, numericId } from "../client/validation.ts";

const action = "download-run";
const JSON_MIME = /^(?:application|text)\/json$|\+json$/u;
const PERMANENT_SOURCE_REFUSALS: ReadonlySet<string | undefined> = new Set([
  "ERR_SOURCE_VIEW_DISABLED",
  "ERR_SOURCE_NONEXISTANT",
]);

export type DownloadedRun = {
  readonly bytes: Uint8Array;
  readonly mime: string;
  readonly isAttachment: boolean;
};

export type RunSourceResult = {
  readonly source?: string;
  readonly error?: ProviderError;
};

export const withRunSource = (
  details: RunDetails,
  { source, error }: RunSourceResult,
): RunDetails => ({
  ...details,
  ...(source !== undefined && { source }),
  ...(source === undefined && error !== undefined && { sourceError: error }),
});

export const parseRunRequest = (
  request?: AbortSignal | { readonly includeSource?: boolean; readonly signal?: AbortSignal },
): { readonly includeSource: boolean; readonly signal?: AbortSignal } => {
  if (request === undefined) {
    return { includeSource: true };
  }
  if (request instanceof AbortSignal) {
    return { includeSource: true, signal: request };
  }
  return {
    includeSource: request.includeSource ?? true,
    ...(request.signal !== undefined && { signal: request.signal }),
  };
};

const isAttachmentDisposition = (headers: HttpResponse["headers"]): boolean =>
  (headers.get("content-disposition") ?? "").trim().toLowerCase().split(";", 1)[0]?.trim() ===
  "attachment";

// The body length is not compared with Content-Length: for a compressed reply from another origin the
// browser shows the encoded length and hides Content-Encoding. `fetch` itself rejects a cut body.
function checkFullDownload(res: HttpResponse): void {
  if (res.status !== 200 || res.headers.get("content-range") !== null) {
    throw malformed();
  }
}

/** Downloads a full run source and passes its verified bytes to `consume`. */
export const downloadRun = async <T>(
  api: Client,
  {
    id,
    consume,
  }: {
    readonly id: RunId;
    readonly consume: (file: DownloadedRun) => Promise<T> | T;
  },
  signal?: AbortSignal,
): Promise<T> =>
  await api.read(
    { action, params: { run_id: numericId(id, true) } },
    async (res) => {
      const isAttachment = isAttachmentDisposition(res.headers);
      const mime = mediaType(res.headers.get("content-type"));
      const isAmbiguousJson = !isAttachment && JSON_MIME.test(mime);
      if (!isAmbiguousJson) {
        checkStatus(res.status);
      }
      const bytes = await res.bytes();
      if (isAmbiguousJson) {
        const envelope = checkDownloadJson(new TextDecoder().decode(bytes), action);
        checkStatus(res.status);
        if (envelope === "okEnvelope") {
          throw malformed();
        }
      }
      checkFullDownload(res);
      return await consume({ bytes, mime, isAttachment });
    },
    signal,
  );

export function rejectHtmlPage({ bytes, mime, isAttachment }: DownloadedRun): void {
  if (isAttachment || mime !== "text/html") {
    return;
  }
  checkLoginPage(new TextDecoder().decode(bytes));
  throw malformed();
}

function decodeSourceText(file: DownloadedRun): string {
  rejectHtmlPage(file);
  const { bytes, mime, isAttachment } = file;
  if (isAttachment || mime === "text/plain" || JSON_MIME.test(mime) || mime.startsWith("text/")) {
    return new TextDecoder().decode(bytes);
  }
  throw malformed();
}

/** eJudge returns the current participant's source as text, or a permanent code when disabled. */
export const runSource = (
  api: Client,
): ((id: RunId, signal?: AbortSignal) => Promise<RunSourceResult>) => {
  const sources = new Map<RunId, string | undefined>();
  return async (id: RunId, signal?: AbortSignal): Promise<RunSourceResult> => {
    if (sources.has(id)) {
      const cached = sources.get(id);
      return cached === undefined ? {} : { source: cached };
    }
    try {
      const source = await downloadRun(api, { id, consume: decodeSourceText }, signal);
      sources.set(id, source);
      return { source };
    } catch (error) {
      if (!isProviderError(error) || error.kind === "sessionExpired") {
        throw error;
      }
      if (PERMANENT_SOURCE_REFUSALS.has(error.code)) {
        sources.set(id, undefined);
        return {};
      }
      // Keep the verdict usable while surfacing the concrete source failure for retry.
      return { error: providerFailureForUi(error) };
    }
  };
};
