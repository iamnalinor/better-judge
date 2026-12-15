import {
  type AccountSession,
  type ContestProvider,
  type ContestSession,
  type Credentials,
  type EnterOptions,
  type InstanceRef,
  isProviderError,
  type ProviderError,
  providerError,
  type UserIdentity,
} from "@better-judge/contract";

import type { OnSessionExpired } from "./reauth-coordinator.ts";

import { closeQuietly } from "./account-auth.ts";
import { type AccountStore, isAccountUser } from "./account-store.ts";
import { isSameContestRef, type SessionRegistry } from "./session-registry.ts";

export const accountRequired = (): ProviderError =>
  providerError({ kind: "forbidden", retryable: false }, "account sign-in required", {
    reason: "ACCOUNT_REQUIRED",
    userMessage: "Войди в аккаунт eJudge, чтобы открыть контест.",
  });

const accountMismatch = () =>
  providerError({ kind: "forbidden", retryable: false }, "account session mismatch");

const isAborted = (signal: AbortSignal | undefined): signal is AbortSignal =>
  signal?.aborted === true;

const reauthAbortError = (signal: AbortSignal): Error =>
  signal.reason instanceof Error
    ? signal.reason
    : new DOMException("Re-authentication aborted", "AbortError");

const buildEnterOptions = (
  context: Parameters<OnSessionExpired>[0],
  signal: AbortSignal | undefined,
): EnterOptions => ({
  ...(signal !== undefined && { signal }),
  ...(context.retryCatalogStatus !== undefined && {
    retryCatalogStatus: context.retryCatalogStatus,
  }),
});

const canAdoptAccount = (
  account: AccountStore,
  expectedUser: UserIdentity,
  nextAccount: AccountSession,
): boolean => {
  const currentUser = account.getUser();
  return (
    currentUser !== undefined &&
    isAccountUser(expectedUser, currentUser) &&
    isAccountUser(expectedUser, nextAccount.user)
  );
};

const adoptOrReject = async (
  {
    account,
    expectedUser,
    nextAccount,
  }: {
    readonly account: AccountStore;
    readonly expectedUser: UserIdentity;
    readonly nextAccount: AccountSession;
  },
  signal: AbortSignal | undefined,
): Promise<void> => {
  if (isAborted(signal)) {
    await closeQuietly(nextAccount);
    throw reauthAbortError(signal);
  }
  if (!canAdoptAccount(account, expectedUser, nextAccount)) {
    await closeQuietly(nextAccount);
    throw account.getUser() === undefined ? accountRequired() : accountMismatch();
  }
  account.adoptSession(nextAccount);
};

export const restoreAccountContest = async (
  {
    account,
    instance,
    onAccountExpired,
  }: {
    readonly account: AccountStore;
    readonly instance: InstanceRef;
    readonly onAccountExpired?: (
      context: { readonly instance: InstanceRef; readonly user: UserIdentity },
      signal?: AbortSignal,
    ) => Promise<AccountSession>;
  },
  context: Parameters<OnSessionExpired>[0],
  signal: AbortSignal | undefined,
): Promise<ContestSession> => {
  const activeUser = account.getUser();
  if (activeUser === undefined) {
    throw accountRequired();
  }
  const enterOptions = buildEnterOptions(context, signal);
  try {
    return await account.renew(context.ref, enterOptions);
  } catch (error) {
    if (
      onAccountExpired === undefined ||
      !isProviderError(error) ||
      error.kind !== "sessionExpired"
    ) {
      throw error;
    }
    const nextAccount = await onAccountExpired({ instance, user: activeUser }, signal);
    await adoptOrReject({ account, expectedUser: activeUser, nextAccount }, signal);
    return await account.renew(context.ref, enterOptions);
  }
};

const enterModalContest = async (
  nextAccount: AccountSession,
  context: Parameters<OnSessionExpired>[0],
  signal: AbortSignal | undefined,
): Promise<ContestSession> => {
  try {
    if (isAborted(signal)) {
      throw reauthAbortError(signal);
    }
    return await nextAccount.enter(context.ref.contestId, buildEnterOptions(context, signal));
  } catch (error) {
    await closeQuietly(nextAccount);
    throw error;
  }
};

const shouldAdoptModalAccount = ({
  account,
  context,
  expectedUser,
  nextAccount,
  registry,
  session,
}: {
  readonly account: AccountStore;
  readonly context: Parameters<OnSessionExpired>[0];
  readonly expectedUser: undefined | UserIdentity;
  readonly nextAccount: AccountSession;
  readonly registry: SessionRegistry;
  readonly session: ContestSession;
}): boolean => {
  const isVersionCurrent =
    context.sessionVersion === undefined ||
    registry.version(context.ref) === context.sessionVersion;
  const isExpectedMatch =
    expectedUser === undefined || canAdoptAccount(account, expectedUser, nextAccount);
  return (
    isExpectedMatch &&
    isVersionCurrent &&
    isAccountUser(nextAccount.user, session.user) &&
    isSameContestRef(context.ref, session.ref)
  );
};

export const createAccountModalSignIn =
  ({
    access,
    account,
    instance,
    registry,
  }: {
    readonly access: NonNullable<ContestProvider["account"]>;
    readonly account: AccountStore;
    readonly instance: InstanceRef;
    readonly registry: SessionRegistry;
  }) =>
  async (
    context: Parameters<OnSessionExpired>[0],
    credentials: Credentials,
    signal?: AbortSignal,
  ): Promise<ContestSession> => {
    const expectedUser = context.user ?? account.getUser();
    const nextAccount = await access.login(instance, credentials, signal);
    const session = await enterModalContest(nextAccount, context, signal);
    if (isAborted(signal)) {
      await Promise.allSettled([closeQuietly(nextAccount), closeQuietly(session)]);
      throw reauthAbortError(signal);
    }
    if (
      !shouldAdoptModalAccount({ account, context, expectedUser, nextAccount, registry, session })
    ) {
      await closeQuietly(nextAccount);
      if (expectedUser !== undefined && account.getUser() === undefined) {
        await closeQuietly(session);
        throw accountRequired();
      }
      return session;
    }
    account.adoptSession(nextAccount);
    return session;
  };
