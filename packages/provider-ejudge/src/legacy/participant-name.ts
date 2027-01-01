import { isProviderError, providerError, type UserIdentity } from "@better-judge/contract";

import type { Client, SessionPair } from "../client/ejudge-client.ts";

import { cellText, pageFragment } from "./html-document.ts";
import { legacyPage } from "./page.ts";

const NON_BREAKING_SPACE = "\u{00A0}";

export async function participantName(
  api: Client,
  { pair, user, contestTitle }: { pair: SessionPair; user: UserIdentity; contestTitle: string },
  signal?: AbortSignal,
): Promise<UserIdentity> {
  const action = "main-page";
  try {
    const displayName = await api.read(
      { action, shouldRetryRead: false },
      async (response) => {
        const markup = await legacyPage(response, action, pair);
        // unpriv_header.csp prints "Name [Contest]: Page title", with a localized page title.
        const title = cellText(pageFragment(markup).querySelector(".main_phrase"));
        const boundary = title.lastIndexOf(
          ` [${contestTitle.replaceAll(NON_BREAKING_SPACE, " ")}]: `,
        );
        return boundary === -1 ? "" : title.slice(0, boundary).trim();
      },
      signal,
    );
    return displayName === "" || displayName === user.login ? user : { ...user, displayName };
  } catch (error) {
    if (!isProviderError(error)) {
      throw error;
    }
    if (error.kind === "protocol" && error.httpStatus === 401) {
      throw providerError({ kind: "sessionExpired", retryable: false }, error, { httpStatus: 401 });
    }
    // The name is optional, but a rejected session or required password change still matters.
    if (
      error.kind === "sessionExpired" ||
      error.kind === "invalidCredentials" ||
      error.notice === "changePassword"
    ) {
      throw error;
    }
    return user;
  }
}
