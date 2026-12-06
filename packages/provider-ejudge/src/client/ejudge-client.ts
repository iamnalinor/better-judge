import {
  type HttpRequest,
  type HttpResponse,
  type InstanceRef,
  providerError,
  type Transport,
} from "@better-judge/contract";

import type { Observe } from "../profile/instance-profile.ts";

import { checkPasswordChangePage, type Reply, unwrap } from "./envelope.ts";
import { execute, isSubmission, transportOperation } from "./retry-policy.ts";
import { entryUrl, mediaType } from "./validation.ts";

export type SessionPair = { readonly SID: string; readonly EJSID: string };
export type Call = { readonly action: string; readonly params?: FormData | Record<string, string> };
export type Client = {
  readonly read: <T>(
    call: Call,
    consume: (response: HttpResponse) => Promise<T>,
    signal?: AbortSignal,
  ) => Promise<T>;
  readonly json: <T>(call: Call, parse: (reply: Reply) => T, signal?: AbortSignal) => Promise<T>;
};
/** Legacy HTML pages read EJSID from HTTP_COOKIE (upstream parse_cookie); SID stays a CGI
parameter on every release. Passing json=1 with an EJSID parameter serves byte-identical pages,
verified against the v3.10.3 and v3.14.0 Docker stands, but the cookie keeps one request shape. */
const LEGACY_ACTIONS = new Set([
  "contests-page",
  "get-file",
  "standings",
  "view-clar",
  "view-clars",
]);
function anonymousRequest(url: URL, call: Call): HttpRequest {
  const target = new URL(url);
  if (
    call.action === "contest-info-json" &&
    call.params !== undefined &&
    !(call.params instanceof FormData)
  ) {
    target.search = new URLSearchParams({
      action: call.action,
      json: "1",
      contest_id: call.params["contest_id"] ?? "",
    }).toString();
  }
  return { method: "GET", url: target.href };
}

function request(url: URL, call: Call, pair?: SessionPair): HttpRequest {
  if (call.action === "probe" || call.action === "contest-info-json") {
    return anonymousRequest(url, call);
  }
  const body = call.params instanceof FormData ? call.params : new URLSearchParams(call.params);
  body.set("action", call.action);
  const isLegacy = LEGACY_ACTIONS.has(call.action);
  if (!isLegacy) {
    body.set("json", "1");
  }
  if (pair !== undefined) {
    body.set("SID", pair.SID);
    if (!isLegacy) {
      body.set("EJSID", pair.EJSID);
    }
  }
  return {
    method: "POST",
    url: url.href,
    body,
    ...(isLegacy && pair !== undefined && { headers: { Cookie: `EJSID=${pair.EJSID}` } }),
  };
}

export function checkStatus(status: number, body?: string): void {
  if (status >= 200 && status < 300) {
    return;
  }
  if (body !== undefined) {
    checkPasswordChangePage(body);
  }
  const kinds: Readonly<Partial<Record<number, "forbidden" | "notFound" | "rateLimited">>> = {
    429: "rateLimited",
    403: "forbidden",
    404: "notFound",
  };
  const kind = kinds[status] ?? "protocol";
  throw providerError({ kind, retryable: false }, "http response", { httpStatus: status });
}

function jsonReply(text: string, status: number, action: string): Reply {
  const isAmbiguous = isSubmission(action) && (status === 408 || (status >= 500 && status < 600));
  if (!text.trimStart().startsWith("{")) {
    if (isAmbiguous) {
      checkPasswordChangePage(text);
      throw providerError(
        { kind: "submitOutcomeUnknown", retryable: false },
        "missing submission receipt",
        { httpStatus: status },
      );
    }
    checkStatus(status, text);
  }
  const reply = unwrap(text, action, isSubmission(action));
  // A validated eJudge receipt or rejection settles the submission even if a gateway rewrote its status.
  if (!isAmbiguous) {
    checkStatus(status);
  }
  return reply;
}

type Connection = {
  readonly instance: InstanceRef;
  readonly transport: Transport;
  readonly observe: Observe;
};
export function client(connection: Connection, session?: () => SessionPair): Client {
  const url = entryUrl(connection.instance);
  const read: Client["read"] = async (call, consume, signal) =>
    await execute(
      call.action,
      async () => {
        const req = request(url, call, session?.());
        const res = await transportOperation(
          async () => await connection.transport.send(req, signal),
        );
        return await consume({
          status: res.status,
          headers: res.headers,
          url: res.url,
          text: async () => await transportOperation(res.text.bind(res)),
          bytes: async () => await transportOperation(res.bytes.bind(res)),
        });
      },
      signal,
    );
  return {
    read,
    json: async (call, parse, signal) =>
      await read(
        call,
        async (res) => {
          const text = await res.text();
          const reply = jsonReply(text, res.status, call.action);
          const mime = mediaType(res.headers.get("content-type"));
          if (mime === "application/json" || mime === "text/json") {
            connection.observe("contentType", mime === "application/json" ? "yes" : "no");
          }
          return parse(reply);
        },
        signal,
      ),
  };
}
