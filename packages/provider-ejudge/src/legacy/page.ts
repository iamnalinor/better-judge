import { type HttpResponse, isProviderError } from "@better-judge/contract";

import { checkStatus, jsonReply, type SessionPair } from "../client/ejudge-client.ts";
import { checkLoginPage } from "../client/envelope.ts";
import { withServerMessage } from "../client/server-message.ts";
import { malformed } from "../client/validation.ts";
import { withoutSecrets } from "./html-document.ts";

/** Shared reader for legacy HTML actions: JSON envelopes mean a rejected request, HTML pages
mean participant content. Session tokens are removed before any parser sees the markup. */
export async function legacyPage(
  res: HttpResponse,
  action: string,
  pair?: SessionPair,
): Promise<string> {
  const markup = await res.text();
  try {
    if (markup.trimStart().startsWith("{")) {
      jsonReply(markup, res.status, action);
      throw malformed();
    }
    checkStatus(res.status, markup);
    checkLoginPage(markup);
  } catch (error) {
    throw isProviderError(error)
      ? withServerMessage(error, { text: markup, response: res })
      : error;
  }
  return pair === undefined ? markup : withoutSecrets(markup, [pair.SID, pair.EJSID]);
}
