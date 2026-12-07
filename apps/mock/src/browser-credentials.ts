import type { CredentialStore } from "@better-judge/contract";

/**
The browser's password manager via the Credential Management API (Chromium, secure context only).

- `store()` after a successful login: the browser offers to save the login and password.
- `get({ password: true, mediation: "optional" })` on the login page: the browser shows its account chooser,
  or signs in silently when the user allowed auto sign-in; the form is then submitted without typing.
- `preventSilentAccess()` on logout: the next sign-in asks instead of going straight in.

Elsewhere (Safari, Firefox, file://) these are no-ops; the `autocomplete` attributes on the form still let
the browser's manager fill it in.
*/

type PasswordCredentialCtor = new (data: {
  id: string;
  password: string;
  name?: string;
}) => Credential;

const ctor = (): PasswordCredentialCtor | undefined =>
  Reflect.get(globalThis, "PasswordCredential") as PasswordCredentialCtor | undefined;

const isSupported = () =>
  typeof window !== "undefined" &&
  globalThis.isSecureContext &&
  Boolean(ctor()) &&
  Boolean(navigator.credentials);

const readPassword = (credential: Credential | null): null | string => {
  if (credential?.type !== "password" || !("password" in credential)) {
    return null;
  }
  const { password } = credential;
  return typeof password === "string" && password.length > 0 ? password : null;
};

export const browserCredentials: CredentialStore = {
  async get(signal) {
    if (!isSupported() || signal?.aborted === true) {
      return null;
    }
    try {
      const options = {
        password: true,
        mediation: "optional",
        ...(signal !== undefined && { signal }),
      } as const;
      const credential = await navigator.credentials.get(options);
      const password = readPassword(credential);
      return credential === null || password === null ? null : { login: credential.id, password };
    } catch {
      return null;
    }
  },
  async store(credentials, signal) {
    const C = ctor();
    if (C === undefined || !isSupported() || signal?.aborted === true) {
      return;
    }
    try {
      await navigator.credentials.store(
        new C({
          id: credentials.login,
          password: credentials.password,
          name: credentials.login,
        }),
      );
    } catch {
      /* declined or refused by the browser */
    }
  },
  async preventSilentAccess() {
    if (!isSupported()) {
      return;
    }
    try {
      await navigator.credentials.preventSilentAccess();
    } catch {
      /* declined or refused by the browser */
    }
  },
};
