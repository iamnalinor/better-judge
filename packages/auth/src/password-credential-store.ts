import {
  type Credentials,
  type CredentialStore,
  type Logger,
  noopLogger,
} from "@better-judge/contract";

import { readPasswordCredentialPlatform } from "./credential-platform.ts";
import { logSafeErrorLabel } from "./log-safe-error.ts";

export type PasswordCredentialStoreOptions = {
  readonly logger?: Logger;
};

type AttemptFailure<T> = {
  readonly message: string;
  /** Result when the password manager refuses; a cancellation propagates instead. */
  readonly refused: T;
  readonly signal?: AbortSignal;
};

/**
A cancellation propagates. A refusal by the password manager is an expected outcome (the user
declined or a policy blocked it), so it is logged by error class only and never by message.
*/
const attempt = async <T>(
  logger: Logger,
  run: () => Promise<T>,
  failure: AttemptFailure<T>,
): Promise<T> => {
  try {
    return await run();
  } catch (error) {
    failure.signal?.throwIfAborted();
    logger.warn(failure.message, { error: logSafeErrorLabel(error) });
    return failure.refused;
  }
};

/** Reads back only a complete pair; a credential without a usable login and password counts as none. */
const readCredentials = (credential: Credential | null | undefined): Credentials | null => {
  if (credential?.type !== "password") {
    return null;
  }
  const password = "password" in credential ? credential.password : undefined;
  const { id } = credential;
  return typeof password === "string" && id.length > 0 && password.length > 0
    ? { login: id, password }
    : null;
};

const requestCredential = async (
  logger: Logger,
  signal: AbortSignal | undefined,
): Promise<Credentials | null> => {
  const platform = readPasswordCredentialPlatform();
  if (platform === null) {
    return null;
  }
  return await attempt(
    logger,
    async () =>
      readCredentials(
        await platform.container.get({
          password: true,
          // Intentionally optional: the browser may ask which saved account to use.
          mediation: "optional",
          ...(signal !== undefined && { signal }),
        }),
      ),
    {
      message: "Password request was refused",
      refused: null,
      ...(signal !== undefined && { signal }),
    },
  );
};

const saveCredential = async (
  logger: Logger,
  credentials: Credentials,
  signal: AbortSignal | undefined,
): Promise<void> => {
  signal?.throwIfAborted();
  const platform = readPasswordCredentialPlatform();
  if (platform === null) {
    return;
  }
  await attempt(
    logger,
    async () => {
      await platform.container.store(
        new platform.create({ id: credentials.login, password: credentials.password }),
      );
    },
    {
      message: "Password save was refused",
      refused: undefined,
      ...(signal !== undefined && { signal }),
    },
  );
};

const preventSilentSignIn = async (
  logger: Logger,
  signal: AbortSignal | undefined,
): Promise<void> => {
  const platform = readPasswordCredentialPlatform();
  if (platform === null) {
    return;
  }
  await attempt(
    logger,
    async () => {
      await platform.container.preventSilentAccess(signal === undefined ? undefined : { signal });
    },
    {
      message: "Silent sign-in prevention was refused",
      refused: undefined,
      ...(signal !== undefined && { signal }),
    },
  );
};

const settleQuietly = async (pending: Promise<void>): Promise<void> => {
  try {
    await pending;
  } catch {
    // Swallow errors from an unrelated preventSilentAccess() caller (such as its AbortError).
  }
};

const awaitSettled = async (
  pending: Promise<void>,
  signal: AbortSignal | undefined,
): Promise<void> => {
  signal?.throwIfAborted();
  if (signal === undefined) {
    await settleQuietly(pending);
    return;
  }
  let onAbort: (() => void) | undefined;
  try {
    await Promise.race([
      settleQuietly(pending),
      new Promise<never>((_resolve, reject) => {
        onAbort = (): void => {
          reject(
            signal.reason instanceof Error
              ? signal.reason
              : new DOMException("Aborted", "AbortError"),
          );
        };
        signal.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
  } finally {
    if (onAbort !== undefined) {
      signal.removeEventListener("abort", onAbort);
    }
  }
};

/**
Browser password manager as a CredentialStore. Where the platform lacks PasswordCredential
(Firefox, Safari) every call is a silent no-op, so the UI falls back to a plain form with
autocomplete. The password is handed to the platform and never kept here.
*/
export const passwordCredentialStore = (
  options: PasswordCredentialStoreOptions = {},
): CredentialStore => {
  const logger = options.logger ?? noopLogger;
  let prevention: Promise<void> | undefined;
  return {
    get: async (signal) => {
      if (prevention !== undefined) {
        await awaitSettled(prevention, signal);
        signal?.throwIfAborted();
      }
      return await requestCredential(logger, signal);
    },
    preventSilentAccess: async (signal) => {
      const pending = preventSilentSignIn(logger, signal);
      prevention = pending;
      try {
        await pending;
      } finally {
        if (prevention === pending) {
          prevention = undefined;
        }
      }
    },
    store: async (credentials, signal) => {
      await saveCredential(logger, credentials, signal);
    },
  };
};
