import {
  type HttpResponse,
  isProviderError,
  type ProviderError,
  providerFailureForUi,
  type RunDetails,
  type RunId,
} from "@better-judge/contract";

import type { SourceAccess } from "../decode/run-details.ts";

import { checkStatus, type Client } from "../client/ejudge-client.ts";
import { checkDownloadJson, checkLoginPage } from "../client/envelope.ts";
import { malformed, mediaType, numericId } from "../client/validation.ts";

const action = "download-run";
const JSON_MIME = /^(?:application|text)\/json$|\+json$/u;
const VIEW_DISABLED = "ERR_SOURCE_VIEW_DISABLED";
const SOURCE_REFUSALS: ReadonlySet<string | undefined> = new Set([
  VIEW_DISABLED,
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

function sourceFailure(error: unknown): ProviderError {
  if (!isProviderError(error) || error.kind === "sessionExpired") {
    throw error;
  }
  return error;
}

type SourceRequest = {
  /** What the latest run status says about viewing the source. */
  readonly access?: SourceAccess;
  readonly signal?: AbortSignal | undefined;
};

/** The jury can open the view later, so an explicit permission lifts that refusal. */
const isSourceUnavailable = (access: SourceAccess, refusal: string | undefined): boolean =>
  access === "hidden" || (refusal === VIEW_DISABLED ? access !== "allowed" : refusal !== undefined);

/** Reads each source once and remembers the refusals that a retry cannot change. */
export const runSource = (
  api: Client,
): ((id: RunId, request?: SourceRequest) => Promise<RunSourceResult>) => {
  const sources = new Map<RunId, string>();
  const refusals = new Map<RunId, string | undefined>();
  return async (id, { access = "unknown", signal } = {}) => {
    const cached = sources.get(id);
    if (cached !== undefined) {
      return { source: cached };
    }
    if (isSourceUnavailable(access, refusals.get(id))) {
      return {};
    }
    try {
      const source = await downloadRun(api, { id, consume: decodeSourceText }, signal);
      sources.set(id, source);
      return { source };
    } catch (error) {
      const failure = sourceFailure(error);
      if (SOURCE_REFUSALS.has(failure.code)) {
        refusals.set(id, failure.code);
        return {};
      }
      // Keep the verdict usable while surfacing the concrete source failure for retry.
      return { error: providerFailureForUi(failure) };
    }
  };
};
