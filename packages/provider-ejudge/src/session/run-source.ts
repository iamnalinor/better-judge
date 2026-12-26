import { type HttpResponse, isProviderError, type RunId } from "@better-judge/contract";

import { checkStatus, type Client } from "../client/ejudge-client.ts";
import { checkLoginPage, unwrap } from "../client/envelope.ts";
import { mediaType, numericId } from "../client/validation.ts";

const action = "download-run";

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

/** Passes a downloaded source to `consume`. eJudge sends rejection details as JSON instead of a source. */
export const downloadRun = async <T>(
  api: Client,
  {
    id,
    consume,
  }: {
    readonly id: RunId;
    readonly consume: (res: HttpResponse, mime: string) => Promise<T>;
  },
  signal?: AbortSignal,
): Promise<T | undefined> =>
  await api.read(
    { action, params: { run_id: numericId(id, true) } },
    async (res) => {
      const mime = mediaType(res.headers.get("content-type"));
      if (mime === "application/json" || mime === "text/json") {
        unwrap(await res.text(), action);
        return;
      }
      checkStatus(res.status);
      return await consume(res, mime);
    },
    signal,
  );

/** eJudge returns the current participant's source as plain text. */
export const runSource = (
  api: Client,
): ((id: RunId, signal?: AbortSignal) => Promise<string | undefined>) => {
  const sources = new Map<RunId, string | undefined>();
  return async (id: RunId, signal?: AbortSignal): Promise<string | undefined> => {
    if (sources.has(id)) {
      return sources.get(id);
    }
    try {
      const source = await downloadRun(
        api,
        {
          id,
          consume: async (res, mime) => {
            if (mime === "text/html") {
              checkLoginPage(await res.text());
              return;
            }
            return mime === "text/plain" ? await res.text() : undefined;
          },
        },
        signal,
      );
      sources.set(id, source);
      return source;
    } catch (error) {
      if (!isProviderError(error) || error.kind === "sessionExpired") {
        throw error;
      }
      if (error.kind === "forbidden" || error.kind === "notFound") {
        sources.set(id, undefined);
      }
      // The verdict and compiler output remain usable when source is denied or temporarily missing.
      return undefined;
    }
  };
};
