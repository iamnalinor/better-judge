import { z } from "zod";

import type { HttpResponse, ProviderError } from "@better-judge/contract";

import { mediaType } from "./validation.ts";

const messageField = z.object({ message: z.unknown().optional() });
const gatewayError = messageField.extend({
  error: z.unknown().optional(),
});

const firstMessage = (values: readonly unknown[]): string | undefined => {
  for (const candidate of values) {
    if (typeof candidate === "string" && candidate.trim() !== "" && !/[<>]/u.test(candidate)) {
      return candidate.trim();
    }
  }
  return undefined;
};

/** Only extract a message, never an HTML page or redirect headers. The client scrubs it afterward. */
export function serverMessage(text: string, response: HttpResponse): string | undefined {
  const body = text.trim();
  if (body.startsWith("{")) {
    try {
      const { message, error } = gatewayError.parse(JSON.parse(body));
      return firstMessage([message, error, messageField.safeParse(error).data?.message]);
    } catch {
      return undefined;
    }
  }
  const isPlainMessage =
    response.status >= 400 &&
    mediaType(response.headers.get("content-type")) === "text/plain" &&
    !/[<>\r\n]/u.test(body);
  return isPlainMessage ? body : undefined;
}

/** Adds what the server or gateway says to a failure that has no reason of its own. */
export function withServerMessage(
  error: ProviderError,
  reply: {
    readonly text: string;
    readonly response: HttpResponse;
    readonly unreadableReason?: string;
  },
): ProviderError {
  const { response, text, unreadableReason } = reply;
  const isUnreadable = error.kind === "submitOutcomeUnknown" || error.cause === "invalid reply";
  if (!isUnreadable && error.uiDiagnostic !== undefined) {
    return error;
  }
  const reason = isUnreadable && response.status < 400 ? unreadableReason : undefined;
  const uiDiagnostic = [reason, serverMessage(text, response)].filter(Boolean).join(": ");
  return uiDiagnostic === "" ? error : Object.assign(error, { uiDiagnostic });
}
