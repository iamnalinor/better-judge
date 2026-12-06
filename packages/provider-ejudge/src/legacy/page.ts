import type { HttpResponse } from "@better-judge/contract";

import { checkStatus, type SessionPair } from "../client/ejudge-client.ts";
import { checkLoginPage, unwrap } from "../client/envelope.ts";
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
    // Error envelopes keep their ProviderError kind; a JSON success is not a participant page.
    unwrap(markup, action);
    throw malformed();
  }
  checkStatus(res.status, markup);
  checkLoginPage(markup);
  return pair === undefined ? markup : withoutSecrets(markup, [pair.SID, pair.EJSID]);
}
