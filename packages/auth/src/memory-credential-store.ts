import type { CredentialStore } from "@better-judge/contract";

/** Yields a microtask like a real store would; nothing is kept, so there is nothing to wait for. */
const settle = async (): Promise<void> => {
  await Promise.resolve();
};

/**
A store for hosts without a usable password manager (extension pages, tests). It keeps nothing:
an expired session always goes back to the user and nothing is ever filled in on its own.
*/
export const memoryCredentialStore = (): CredentialStore => ({
  get: async () => {
    await settle();
    return null;
  },
  preventSilentAccess: settle,
  store: settle,
});
