import type { HttpResponse } from "@better-judge/contract";

import { checkStatus, type SessionPair } from "../client/ejudge-client.ts";
import { checkJsonError, checkLoginPage } from "../client/envelope.ts";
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
  if (markup.trimStart().startsWith("{")) {
    checkJsonError(markup, action);
    checkStatus(res.status);
    throw malformed();
  }
  checkStatus(res.status, markup);
  checkLoginPage(markup);
  return pair === undefined ? markup : withoutSecrets(markup, [pair.SID, pair.EJSID]);
}
