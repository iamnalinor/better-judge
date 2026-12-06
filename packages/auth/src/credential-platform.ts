/**
The password-manager half of the Credential Management API ships in Chromium only and is no
longer described by lib.dom.d.ts, so its surface is typed here and reached through `unknown`.
*/

export type PasswordRequestOptions = {
  readonly password: true;
  /** The only mediation this package ever asks for: the browser signs in silently when the user allowed it. */
  readonly mediation: "optional";
  readonly signal?: AbortSignal;
};

export type PasswordCredentialsContainer = {
  readonly get: (options: PasswordRequestOptions) => Promise<Credential | null | undefined>;
  readonly store: (credential: Credential) => Promise<void>;
  readonly preventSilentAccess: (options?: { readonly signal?: AbortSignal }) => Promise<void>;
};

export type PasswordCredentialConstructor = new (data: {
  readonly id: string;
  readonly password: string;
}) => Credential;

export type PasswordCredentialPlatform = {
  readonly container: PasswordCredentialsContainer;
  readonly create: PasswordCredentialConstructor;
};

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

const isPasswordCredentialsContainer = (value: unknown): value is PasswordCredentialsContainer =>
  isObject(value) &&
  "get" in value &&
  typeof value.get === "function" &&
  "preventSilentAccess" in value &&
  typeof value.preventSilentAccess === "function" &&
  "store" in value &&
  typeof value.store === "function";

const isPasswordCredentialConstructor = (value: unknown): value is PasswordCredentialConstructor =>
  typeof value === "function";

const readPasswordCredentialConstructor = (): null | PasswordCredentialConstructor => {
  const host: object = globalThis;
  const create: unknown = "PasswordCredential" in host ? host.PasswordCredential : undefined;
  return isPasswordCredentialConstructor(create) ? create : null;
};

const readPasswordCredentialsContainer = (): null | PasswordCredentialsContainer => {
  const browser: unknown = globalThis.navigator;
  const container: unknown =
    isObject(browser) && "credentials" in browser ? browser.credentials : undefined;
  return isPasswordCredentialsContainer(container) ? container : null;
};

/**
Returns null where the platform cannot offer stored passwords: Firefox, Safari or an insecure
context. Nothing is captured at module load, so a page that loads before its origin is secure
still gets the password manager once it is.
*/
export const readPasswordCredentialPlatform = (): null | PasswordCredentialPlatform => {
  if (!globalThis.isSecureContext) {
    return null;
  }
  const container = readPasswordCredentialsContainer();
  const create = readPasswordCredentialConstructor();
  if (container === null || create === null) {
    return null;
  }
  return {
    container,
    create,
  };
};
