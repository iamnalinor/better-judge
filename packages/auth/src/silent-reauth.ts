import {
  type ContestProvider,
  type ContestRef,
  type ContestSession,
  type Credentials,
  type CredentialStore,
  isProviderError,
  type Logger,
  noopLogger,
  providerError,
  type ProviderError,
  type UserIdentity,
} from "@better-judge/contract";

import { logSafeErrorLabel } from "./log-safe-error.ts";

/** What is known when a request fails because its session expired. */
export type SessionExpiry = {
  readonly ref: ContestRef;
  /** Absent for anonymous requests, which have no account to sign in for. */
  readonly user?: UserIdentity;
};

/** Restores the session of an expired request, or rejects with the error the UI acts on. */
export type SilentReauth = (expiry: SessionExpiry, signal?: AbortSignal) => Promise<ContestSession>;

export type SilentReauthOptions = {
  readonly provider: ContestProvider;
  readonly credentials: CredentialStore;
  readonly logger?: Logger;
};

/** Throttles repeated automatic logins after a successful sign-in or a rejected password. */
const SILENT_REAUTH_COOLDOWN_MS = 60_000;

type DeclineReason =
  | "anonymous-request"
  | "identity-mismatch"
  | "no-matching-credential"
  | "recent-attempt"
  | "rejected-password";

type LogContext = {
  readonly logger: Logger;
  readonly ref: ContestRef;
};

type ReauthState = {
  readonly credentials: CredentialStore;
  readonly lastAttemptAt: Map<string, number>;
  readonly logger: Logger;
  readonly provider: ContestProvider;
};

/** Everything one silent sign-in needs; built once per expiry event. */
type Attempt = {
  readonly key: string;
  readonly ref: ContestRef;
  readonly user: UserIdentity;
};

/** Keep the classification only. Provider diagnostics can contain request data. */
const safeFailure = (error: unknown): ProviderError => {
  if (!isProviderError(error)) {
    return providerError({ kind: "protocol", retryable: false }, undefined);
  }
  const { kind, retryable } = error;
  return providerError(
    kind === "submitOutcomeUnknown" ? { kind, retryable: false } : { kind, retryable },
    undefined,
  );
};

/** The request stays expired for the caller: the UI has to ask the user instead of retrying. */
const decline = (
  context: LogContext,
  reason: DeclineReason,
  hint?: ProviderError,
): ProviderError => {
  context.logger.debug("Silent re-authentication declined", {
    contestId: context.ref.contestId,
    reason,
  });
  return providerError({ kind: "sessionExpired", retryable: false }, hint);
};

const isSameContest = (left: ContestRef, right: ContestRef): boolean =>
  left.instance.origin === right.instance.origin &&
  left.instance.entryPath === right.instance.entryPath &&
  left.contestId === right.contestId;

const isCoolingDown = (lastAttemptAt: ReadonlyMap<string, number>, key: string): boolean => {
  const last = lastAttemptAt.get(key);
  return last !== undefined && Date.now() - last < SILENT_REAUTH_COOLDOWN_MS;
};

/** Decides whether a silent sign-in may start at all; concurrent requests share one event upstream. */
const admit = (state: ReauthState, expiry: SessionExpiry): Attempt => {
  const context = { logger: state.logger, ref: expiry.ref };
  if (expiry.user === undefined) {
    throw decline(context, "anonymous-request");
  }
  const { ref, user } = expiry;
  const key = JSON.stringify([ref.instance.origin, ref.instance.entryPath, ref.contestId, user.id]);
  if (isCoolingDown(state.lastAttemptAt, key)) {
    throw decline(context, "recent-attempt");
  }
  return { key, ref, user };
};

const readStoredPassword = async (
  store: CredentialStore,
  signal: AbortSignal | undefined,
): Promise<Credentials | null> => {
  try {
    return await store.get(signal);
  } catch (error) {
    signal?.throwIfAborted();
    throw safeFailure(error);
  }
};

/** Exactly one login. A password the judge rejected becomes the expiry the user has to resolve. */
const signIn = async (
  state: ReauthState,
  attempt: Attempt,
  { credentials, signal }: { readonly credentials: Credentials; readonly signal?: AbortSignal },
): Promise<ContestSession> => {
  try {
    return await state.provider.login(attempt.ref, credentials, signal);
  } catch (error) {
    const failure = safeFailure(error);
    if (failure.kind === "invalidCredentials") {
      state.lastAttemptAt.set(attempt.key, Date.now());
      signal?.throwIfAborted();
      throw decline({ logger: state.logger, ref: attempt.ref }, "rejected-password", failure);
    }
    signal?.throwIfAborted();
    throw failure;
  }
};

/** Ends a session that will not be used, so a sign-out racing this sign-in leaves nothing alive. */
const discardSession = async (session: ContestSession, context: LogContext): Promise<void> => {
  try {
    await session.logout();
  } catch (error) {
    context.logger.warn("Discarding an unused session failed", {
      contestId: context.ref.contestId,
      error: logSafeErrorLabel(error),
    });
  }
};

/** One silent sign-in per event. The session is checked before anyone can use it. */
const restore = async (
  state: ReauthState,
  attempt: Attempt,
  signal: AbortSignal | undefined,
): Promise<ContestSession> => {
  const context = { logger: state.logger, ref: attempt.ref };
  const stored = await readStoredPassword(state.credentials, signal);
  signal?.throwIfAborted();
  if (stored?.login !== attempt.user.login) {
    throw decline(context, "no-matching-credential");
  }
  const session = await signIn(state, attempt, {
    credentials: stored,
    ...(signal !== undefined && { signal }),
  });
  const isExpected =
    signal?.aborted !== true &&
    isSameContest(session.ref, attempt.ref) &&
    session.user.id === attempt.user.id;
  if (!isExpected) {
    await discardSession(session, context);
    signal?.throwIfAborted();
    throw decline(context, "identity-mismatch");
  }
  state.lastAttemptAt.set(attempt.key, Date.now());
  return session;
};

/**
Signs in with a stored password for the expired account. Missing or rejected credentials,
a cooldown, and a mismatched session reject with `sessionExpired`. Other provider failures
retain their kind and retryability without upstream diagnostics. No failed request is retried
here. Cancellation discards a session if the provider returned it to this handler.
*/
export const createSilentReauth = (options: SilentReauthOptions): SilentReauth => {
  const state: ReauthState = {
    credentials: options.credentials,
    lastAttemptAt: new Map<string, number>(),
    logger: options.logger ?? noopLogger,
    provider: options.provider,
  };
  return async (expiry, signal) => {
    signal?.throwIfAborted();
    const attempt = admit(state, expiry);
    return await restore(state, attempt, signal);
  };
};
