import { isProviderError, type UserIdentity } from "@better-judge/contract";

import type { Client, SessionPair } from "../client/ejudge-client.ts";

import { hasDisplayName } from "../decode/login.ts";
import { cellText, pageFragment } from "./html-document.ts";
import { legacyPage } from "./page.ts";

export async function participantName(
  api: Client,
  { pair, user, contestTitle }: { pair: SessionPair; user: UserIdentity; contestTitle: string },
  signal?: AbortSignal,
): Promise<UserIdentity> {
  if (hasDisplayName(user)) {
    return user;
  }
  const action = "main-page";
  try {
    const displayName = await api.read(
      { action, shouldRetryRead: false },
      async (response) => {
        const markup = await legacyPage(response, action, pair);
        // unpriv_header.csp prints "Name [Contest]: Page title", with a localized page title.
        const title = cellText(pageFragment(markup).querySelector(".main_phrase"));
        const boundary = title.lastIndexOf(` [${contestTitle.replaceAll("\u{00A0}", " ")}]: `);
        return boundary === -1 ? "" : title.slice(0, boundary).trim();
      },
      signal,
    );
    return displayName === "" || displayName === user.login ? user : { ...user, displayName };
  } catch (error) {
    // The name is optional, but a rejected session or required password change still matters.
    if (
      !isProviderError(error) ||
      error.kind === "sessionExpired" ||
      error.cause === "password change required"
    ) {
      throw error;
    }
    return user;
  }
}
