import { z } from "zod";

import type { HttpResponse, ProviderError } from "@better-judge/contract";

import { mediaType } from "./validation.ts";

const messageField = z.object({ message: z.unknown().optional() });
const gatewayError = messageField.extend({
  error: z.unknown().optional(),
});

export function safeDiagnosticMessage(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const text = value.trim();
  return text === "" || /[<>]/u.test(text) ? undefined : text;
}

const firstMessage = (values: readonly unknown[]): string | undefined => {
  for (const candidate of values) {
    const message = safeDiagnosticMessage(candidate);
    if (message !== undefined) {
      return message;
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
    readonly unreadableReason?: "invalidQuestionResponse";
  },
): ProviderError {
  const { response, text, unreadableReason } = reply;
  const isUnreadable = error.kind === "submitOutcomeUnknown" || error.cause === "invalid reply";
  if (!isUnreadable && error.uiDiagnostic !== undefined) {
    return error;
  }
  const reason = isUnreadable && response.status < 400 ? unreadableReason : undefined;
  const uiDiagnostic = serverMessage(text, response);
  return Object.assign(
    error,
    reason === undefined ? {} : { diagnosticKey: reason },
    uiDiagnostic === undefined ? {} : { uiDiagnostic },
  );
}
