import { vi } from "vitest";

import type { Credentials } from "@better-judge/contract";

/** One `navigator.credentials.get()` call exactly as the store made it. */
export type PasswordRequest = {
  readonly mediation: "optional";
  readonly password: true;
  readonly signal?: AbortSignal;
};

export type PasswordLookup = (options: PasswordRequest) => Credential | Promise<Credential | null>;

export type PasswordManagerCalls = {
  readonly gets: PasswordRequest[];
  readonly preventSilentAccess: (AbortSignal | undefined)[];
  readonly stores: SavedPassword[];
};

export type PasswordManagerBehaviour = {
  /** Replaces the saved-password lookup, which by default resolves the saved pair or null. */
  readonly get?: PasswordLookup;
  readonly preventSilentAccess?: () => Promise<void> | void;
  readonly saved?: Credentials | null;
  readonly store?: () => Promise<void> | void;
  /** Firefox and Safari: `navigator.credentials` exists for other APIs, but there is no password class. */
  readonly withoutPasswordCredential?: boolean;
};

/** What `new PasswordCredential({ id, password })` produces in the browser. */
export class SavedPassword implements Credential {
  readonly id: string;
  readonly name: string;
  readonly password: string;
  readonly type = "password";
  constructor(data: { readonly id: string; readonly password: string }) {
    this.id = data.id;
    this.name = data.id;
    this.password = data.password;
  }
}

/**
 * Puts the Chromium password-manager surface on the global object. Call `vi.unstubAllGlobals()`
 * in `afterEach` to remove it.
 */
export const installPasswordManager = (
  behaviour: PasswordManagerBehaviour = {},
): PasswordManagerCalls => {
  const calls: PasswordManagerCalls = { gets: [], preventSilentAccess: [], stores: [] };
  const container = {
    get: async (options: PasswordRequest): Promise<Credential | null> => {
      calls.gets.push(options);
      if (behaviour.get !== undefined) {
        return await behaviour.get(options);
      }
      const saved = behaviour.saved ?? null;
      return saved === null
        ? null
        : new SavedPassword({ id: saved.login, password: saved.password });
    },
    preventSilentAccess: async (options?: { readonly signal?: AbortSignal }): Promise<void> => {
      calls.preventSilentAccess.push(options?.signal);
      await behaviour.preventSilentAccess?.();
    },
    store: async (credential: Credential): Promise<void> => {
      if (credential instanceof SavedPassword) {
        calls.stores.push(credential);
      }
      await behaviour.store?.();
    },
  };
  vi.stubGlobal(
    "PasswordCredential",
    behaviour.withoutPasswordCredential === true ? undefined : SavedPassword,
  );
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("navigator", { credentials: container });
  return calls;
};
