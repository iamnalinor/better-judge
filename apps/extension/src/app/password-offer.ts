import { browser } from "@wxt-dev/browser";

import type { CredentialStore } from "@better-judge/contract";

import { noopCredentialStore } from "@better-judge/auth";

/** Binds password offers to this exact app document's completed frame handshake. */
export const writer = crypto.randomUUID();

export const passwordOffers = (currentLogin: () => string | undefined): CredentialStore => ({
  ...noopCredentialStore(),
  store: async ({ login, password }, signal) => {
    if (login === "" || password === "" || signal?.aborted === true || login !== currentLogin()) {
      return;
    }
    try {
      await browser.runtime.sendMessage({ type: "offer-password", writer, login, password });
    } catch {
      // The tab may be gone. Neither the message nor a browser exception belongs in diagnostics.
    }
  },
});
