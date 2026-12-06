export type Credentials = { readonly login: string; readonly password: string };

export type CredentialStore = {
  readonly get: (signal?: AbortSignal) => Promise<Credentials | null>;
  readonly store: (credentials: Credentials, signal?: AbortSignal) => Promise<void>;
  readonly preventSilentAccess: (signal?: AbortSignal) => Promise<void>;
};
