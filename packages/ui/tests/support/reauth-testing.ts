import type { ReauthCoordinator } from "@better-judge/ui";

import { type ProviderError, providerError } from "@better-judge/contract";

/** The request's session is gone; the app has to restore it before anything else. */
export const expired = (): ProviderError =>
  providerError({ kind: "sessionExpired", retryable: false }, null);

export const refused = (): ProviderError =>
  providerError({ kind: "invalidCredentials", retryable: false }, null);

/** How a silent handler reports that the judge refused the stored password. */
export const declined = (cause: ProviderError): ProviderError =>
  providerError({ kind: "sessionExpired", retryable: false }, cause);

/** Resolves once the dialog is open; `shown` lists every prompt the coordinator opened. */
export const trackPrompts = (coordinator: Pick<ReauthCoordinator, "getPrompt" | "subscribe">) => {
  const shown = new Set<number>();
  const opened = Promise.withResolvers<undefined>();
  coordinator.subscribe(() => {
    const prompt = coordinator.getPrompt();
    if (prompt === null) {
      return;
    }
    shown.add(prompt.id);
    opened.resolve(undefined);
  });
  return { opened: opened.promise, shown: () => [...shown] };
};
