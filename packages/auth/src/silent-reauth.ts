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

/**
A judge that rejects a session it issued moments ago is broken. Another login per account and
contest inside this window cannot fix that and would turn every poll into a login, so the user
signs in by hand instead. A genuine expiry comes hours apart and never meets this limit.
*/
const SILENT_REAUTH_COOLDOWN_MS = 60_000;

type DeclineReason =
  | "anonymous-request"
  | "identity-mismatch"
  | "no-matching-credential"
  | "recent-sign-in"
  | "rejected-password";

type LogContext = {
  readonly logger: Logger;
  readonly ref: ContestRef;
};

type ReauthState = {
  readonly credentials: CredentialStore;
  readonly lastSignInAt: Map<string, number>;
  readonly logger: Logger;
  readonly provider: ContestProvider;
};

/** Everything one silent sign-in needs; built once per expiry event. */
type Attempt = {
  readonly key: string;
  readonly ref: ContestRef;
  readonly user: UserIdentity;
};

const expired = (cause: unknown): ProviderError =>
  providerError({ kind: "sessionExpired", retryable: false }, cause);

/** The request stays expired for the caller: the UI has to ask the user instead of retrying. */
const decline = (
  context: LogContext,
  reason: DeclineReason,
  cause: unknown = new Error(reason),
): ProviderError => {
  context.logger.debug("Silent re-authentication declined", {
    contestId: context.ref.contestId,
    reason,
  });
  return expired(cause);
};

const isSameContest = (left: ContestRef, right: ContestRef): boolean =>
  left.instance.origin === right.instance.origin &&
  left.instance.entryPath === right.instance.entryPath &&
  left.contestId === right.contestId;

const isCoolingDown = (lastSignInAt: ReadonlyMap<string, number>, key: string): boolean => {
  const last = lastSignInAt.get(key);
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
  if (isCoolingDown(state.lastSignInAt, key)) {
    throw decline(context, "recent-sign-in");
  }
  return { key, ref, user };
};

/** The stored credential counts only when it belongs to the account whose session expired. */
const loadCredential = async (context: {
  readonly login: string;
  readonly store: CredentialStore;
  readonly signal?: AbortSignal;
}): Promise<Credentials | null> => {
  const stored = await context.store.get(context.signal);
  return stored?.login === context.login ? stored : null;
};

/** Exactly one login. A password the judge rejected becomes the expiry the user has to resolve. */
const signIn = async (
  context: LogContext,
  input: {
    readonly credentials: Credentials;
    readonly provider: ContestProvider;
    readonly signal?: AbortSignal;
  },
): Promise<ContestSession> => {
  try {
    return await input.provider.login(context.ref, input.credentials, input.signal);
  } catch (error) {
    input.signal?.throwIfAborted();
    if (isProviderError(error) && error.kind === "invalidCredentials") {
      throw decline(context, "rejected-password", error);
    }
    throw error;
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
  const stored = await loadCredential({
    login: attempt.user.login,
    store: state.credentials,
    ...(signal !== undefined && { signal }),
  });
  signal?.throwIfAborted();
  if (stored === null) {
    throw decline(context, "no-matching-credential");
  }
  const session = await signIn(context, {
    credentials: stored,
    provider: state.provider,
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
  return session;
};

/**
Signs the user back in without a dialog when the browser holds a password for the account whose
session expired. Every other outcome rejects with `sessionExpired`, which leaves the decision to
the user; nothing here retries the request that failed, so a submission is never repeated.
An aborted signal (a sign-out, a navigation) cancels the attempt and discards its session.
*/
export const createSilentReauth = (options: SilentReauthOptions): SilentReauth => {
  const state: ReauthState = {
    credentials: options.credentials,
    lastSignInAt: new Map<string, number>(),
    logger: options.logger ?? noopLogger,
    provider: options.provider,
  };
  return async (expiry, signal) => {
    signal?.throwIfAborted();
    const attempt = admit(state, expiry);
    const session = await restore(state, attempt, signal);
    state.lastSignInAt.set(attempt.key, Date.now());
    return session;
  };
};
