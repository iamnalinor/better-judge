import {
  type ContestRef,
  type CredentialStore,
  isProviderError,
  type Logger,
} from "@better-judge/contract";

/**
Offers a password the user typed by hand to the password manager, under the login the judge
confirmed. The offer is best effort: a refusal is logged without the password and never affects
the signed-in state.
*/
export const persistCredentials = async (options: {
  readonly credentials: CredentialStore | undefined;
  readonly logger: Logger;
  readonly login: string;
  readonly password: string;
  readonly ref?: ContestRef;
}): Promise<void> => {
  if (options.credentials === undefined) {
    return;
  }
  try {
    await options.credentials.store({ login: options.login, password: options.password });
  } catch (error) {
    options.logger.warn("Credential store failed", {
      contestId: options.ref?.contestId,
      error: isProviderError(error) ? error.kind : "CredentialStoreError",
    });
  }
};
