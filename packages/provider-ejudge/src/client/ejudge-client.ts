import {
  type HttpRequest,
  type HttpResponse,
  type InstanceRef,
  isProviderError,
  parseRetryAfterMs,
  providerError,
  type Transport,
} from "@better-judge/contract";

import type { Observe } from "../profile/instance-profile.ts";

import { type ServerClock, serverClock } from "../session/server-clock.ts";
import { checkPasswordChangePage, type Reply, unwrap } from "./envelope.ts";
import { requestFailure } from "./request-failure.ts";
import { execute, isReadOnlyAction, isSubmission, transportOperation } from "./retry-policy.ts";
import { entryUrl, mediaType } from "./validation.ts";

export type SessionPair = { readonly SID: string; readonly EJSID: string };
export type Call = {
  readonly action: string;
  readonly params?: FormData | Record<string, string>;
  readonly shouldRetryRead?: false;
  readonly shouldUseSingleAttempt?: true;
};
export type Client = {
  readonly read: <T>(
    call: Call,
    consume: (response: HttpResponse) => Promise<T>,
    signal?: AbortSignal,
  ) => Promise<T>;
  readonly json: <T>(call: Call, parse: (reply: Reply) => T, signal?: AbortSignal) => Promise<T>;
  readonly clock?: ServerClock;
};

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
  if (call.action !== "contests-page") {
    body.set("json", "1");
  }
  if (pair !== undefined) {
    body.set("SID", pair.SID);
    body.set("EJSID", pair.EJSID);
  }
  return {
    method: "POST",
    url: url.href,
    body,
    ...(isReadOnlyAction(call.action) && { isReadOnly: true }),
  };
}

const RETRYABLE_SERVER_STATUSES = new Set([500, 502, 503, 504]);

export function checkStatus(status: number, body?: string): void {
  if (status >= 200 && status < 300) {
    return;
  }
  if (body !== undefined) {
    checkPasswordChangePage(body);
  }
  if (status === 408) {
    throw providerError({ kind: "timeout", retryable: true }, "http response", {
      httpStatus: status,
    });
  }
  if (status === 429) {
    throw providerError({ kind: "rateLimited", retryable: true }, "http response", {
      httpStatus: status,
    });
  }
  const kinds: Readonly<Partial<Record<number, "forbidden" | "notFound">>> = {
    403: "forbidden",
    404: "notFound",
  };
  const kind = kinds[status] ?? "protocol";
  const isRetryable = RETRYABLE_SERVER_STATUSES.has(status);
  throw providerError({ kind, retryable: isRetryable }, "http response", { httpStatus: status });
}

function isAmbiguousSubmission(action: string, status: number): boolean {
  return isSubmission(action) && (status === 408 || (status >= 500 && status < 600));
}

function parseJsonReply({
  text,
  status,
  action,
  onServerTime,
}: {
  readonly text: string;
  readonly status: number;
  readonly action: string;
  readonly onServerTime?: (serverTimeMs: number) => void;
}): Reply {
  const isAmbiguous = isAmbiguousSubmission(action, status);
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
  let reply: Reply;
  try {
    reply = unwrap(text, action, {
      requiresJudgeRejection: isSubmission(action),
      ...(onServerTime !== undefined && { onServerTime }),
    });
  } catch (error) {
    if (!isAmbiguous && isProviderError(error) && error.cause === "invalid reply") {
      checkStatus(status);
    }
    throw error;
  }
  // A validated eJudge receipt or rejection settles the submission even if a gateway rewrote its status.
  if (!isAmbiguous) {
    checkStatus(status);
  }
  return reply;
}

export function jsonReply(text: string, status: number, action: string): Reply {
  return parseJsonReply({ text, status, action });
}

function readJsonReply(
  res: HttpResponse,
  text: string,
  {
    action,
    onServerTime,
  }: { readonly action: string; readonly onServerTime?: (serverTimeMs: number) => void },
): Reply {
  try {
    return parseJsonReply({
      text,
      status: res.status,
      action,
      ...(onServerTime !== undefined && { onServerTime }),
    });
  } catch (error) {
    if (!isProviderError(error) || (res.status !== 429 && res.status !== 503)) {
      throw error;
    }
    const delay = parseRetryAfterMs(res.headers.get("retry-after"));
    throw delay === undefined
      ? error
      : Object.assign(error, { retryAfterMs: delay, retryAt: Date.now() + delay });
  }
}

type Connection = {
  readonly instance: InstanceRef;
  readonly transport: Transport;
  readonly observe: Observe;
};

function readAttempt(
  { instance, transport }: Connection,
  session: (() => SessionPair) | undefined,
) {
  const url = entryUrl(instance);
  return async <T>(
    call: Call,
    consume: (response: HttpResponse, sentAt: number) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> =>
    await execute(
      {
        action: call.action,
        signal,
        shouldRetryRead: call.shouldUseSingleAttempt === true ? false : call.shouldRetryRead,
      },
      async () => {
        const pair = session?.();
        const req = request(url, call, pair);
        let response: HttpResponse | undefined;
        // A logout exception can echo credentials from an earlier request. Only the safe
        // transport classification and status are needed for session cleanup.
        const shouldExposeDiagnostic = call.action !== "logout";
        const sentAt = performance.now();
        try {
          const res = await transportOperation(
            async () => await transport.send(req, signal),
            shouldExposeDiagnostic,
          );
          response = res;
          return await consume(
            {
              status: res.status,
              headers: res.headers,
              url: res.url,
              text: async () =>
                await transportOperation(res.text.bind(res), shouldExposeDiagnostic),
              bytes: async () =>
                await transportOperation(res.bytes.bind(res), shouldExposeDiagnostic),
            },
            sentAt,
          );
        } catch (error) {
          throw isProviderError(error)
            ? await requestFailure(error, {
                action: call.action,
                req,
                sessionSecrets: pair === undefined ? [] : [pair.SID, pair.EJSID],
                url,
                response,
              })
            : error;
        }
      },
    );
}

export function client(connection: Connection, session?: () => SessionPair): Client {
  const send = readAttempt(connection, session);
  const clock = serverClock();
  let requested = 0;
  let observed = 0;
  return {
    clock,
    read: async (call, consume, signal) =>
      await send(call, async (res) => await consume(res), signal),
    json: async (call, parse, signal) => {
      const sequence = ++requested;
      const { mime, result } = await send(
        call,
        async (res, sentAt) => {
          const text = await res.text();
          const receivedAt = performance.now();
          const reply = readJsonReply(res, text, {
            action: call.action,
            onServerTime: (serverTimeMs) => {
              clock.observe({ sentAt, receivedAt, serverTimeMs });
            },
          });
          return { mime: mediaType(res.headers.get("content-type")), result: parse(reply) };
        },
        signal,
      );
      if (sequence > observed && (mime === "application/json" || mime === "text/json")) {
        observed = sequence;
        connection.observe("contentType", mime === "application/json" ? "yes" : "no");
      }
      return result;
    },
  };
}
