export type Credentials = { readonly login: string; readonly password: string };

export type CredentialStore = {
  readonly get: (
    mediation: "optional" | "silent",
    signal?: AbortSignal,
  ) => Promise<Credentials | null>;
  readonly store: (credentials: Credentials, signal?: AbortSignal) => Promise<void>;
  readonly preventSilentAccess: (signal?: AbortSignal) => Promise<void>;
};
