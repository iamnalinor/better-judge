import {
  type AccountAccess,
  type AccountSession,
  type ContestRef,
  type ContestSession,
  type Credentials,
  type EnterOptions,
  type InstanceRef,
  isProviderError,
  providerError,
  type RetryCatalogStatus,
  type UserIdentity,
} from "@better-judge/contract";

import type { ConnectionMonitor } from "./connection-monitor.ts";

import {
  accountAuthentication,
  type AccountAuthentication,
  type AccountState,
  cancelled,
  closeQuietly,
  withLifetime,
} from "./account-auth.ts";
import { isSameContestRef, type SessionRegistry } from "./session-registry.ts";

export const isAccountUser = (account: UserIdentity, candidate: UserIdentity): boolean =>
  account.id === candidate.id && account.login === candidate.login;

export type AccountStore = {
  readonly login: (credentials: Credentials, signal?: AbortSignal) => Promise<void>;
  readonly restore: (signal?: AbortSignal) => Promise<void>;
  /** Replaces the active account session in place during re-authentication without clearing contest UI state. */
  readonly adoptSession: (session: AccountSession) => void;
  readonly getUser: () => undefined | UserIdentity;
  readonly getDisplayUser: () => undefined | UserIdentity;
  readonly subscribe: (listener: () => void) => () => void;
  readonly catalog: AccountSession["catalog"]["load"];
  readonly enter: (
    ref: ContestRef,
    options?: { readonly retryCatalogStatus?: RetryCatalogStatus },
  ) => Promise<void>;
  readonly renew: (ref: ContestRef, options?: EnterOptions) => Promise<ContestSession>;
  readonly signOut: (signal?: AbortSignal) => Promise<void>;
  readonly dispose: () => void;
};

type AccountDeps = {
  readonly access: AccountAccess;
  readonly instance: InstanceRef;
  readonly connection: ConnectionMonitor;
  readonly registry: SessionRegistry;
  readonly clearContests: () => Promise<void>;
};

const enterVerifiedContest = async (
  state: AccountState,
  ref: ContestRef,
  options: EnterOptions | undefined,
): Promise<ContestSession> => {
  const signal = withLifetime(state.lifetime, options?.signal);
  signal.throwIfAborted();
  const session = await state.session.enter(ref.contestId, {
    signal,
    ...(options?.retryCatalogStatus !== undefined && {
      retryCatalogStatus: options.retryCatalogStatus,
    }),
  });
  const isMatch =
    isAccountUser(state.session.user, session.user) && isSameContestRef(ref, session.ref);
  if (!isMatch || signal.aborted) {
    await closeQuietly(session);
    signal.throwIfAborted();
    throw providerError(
      { kind: "forbidden", retryable: false },
      "account contest session mismatch",
    );
  }
  return session;
};

const accountOperations = (
  { instance, registry, connection }: AccountDeps,
  auth: AccountAuthentication,
) => {
  const whenActive = async <T>(
    state: AccountState,
    run: () => Promise<T>,
    shouldExpireOnSessionExpired = true,
  ): Promise<T> => {
    const startedEpoch = connection.getFailureEpoch?.();
    try {
      const result = await run();
      if (!auth.isActive(state)) {
        throw cancelled();
      }
      connection.reportSuccess(startedEpoch);
      return result;
    } catch (error) {
      connection.reportNetworkError(error);
      if (
        shouldExpireOnSessionExpired &&
        auth.isActive(state) &&
        isProviderError(error) &&
        error.kind === "sessionExpired"
      ) {
        await auth.expire();
      }
      throw error;
    }
  };

  const open = async (
    state: AccountState,
    ref: ContestRef,
    {
      options,
      shouldExpireOnSessionExpired = true,
    }: { readonly options?: EnterOptions; readonly shouldExpireOnSessionExpired?: boolean } = {},
  ) => {
    if (!isSameContestRef(ref, { instance, contestId: ref.contestId })) {
      throw providerError({ kind: "forbidden", retryable: false }, "account instance mismatch");
    }
    return await whenActive(
      state,
      async () => await enterVerifiedContest(state, ref, options),
      shouldExpireOnSessionExpired,
    );
  };

  const register = async (
    state: AccountState,
    ref: ContestRef,
    options: { readonly epoch: number; readonly retryCatalogStatus?: RetryCatalogStatus },
  ) => {
    try {
      const session = await open(state, ref, { options });
      if (
        auth.isActive(state) &&
        registry.logoutEpoch(ref) === options.epoch &&
        registry.get(ref) === undefined
      ) {
        registry.set(session);
      } else {
        await closeQuietly(session);
      }
    } finally {
      state.openings.delete(ref.contestId);
    }
  };
  return { whenActive, open, register };
};

export const createAccountStore = (deps: AccountDeps): AccountStore => {
  const { access, instance, registry } = deps;
  const auth = accountAuthentication(deps);
  const { whenActive, open, register } = accountOperations(deps, auth);
  return {
    login: async (credentials, signal) => {
      await auth.authenticate(
        async (sig) => await access.login(instance, credentials, sig),
        signal,
      );
    },
    restore: async (signal) => {
      await auth.authenticate(async (sig) => await access.restore?.(instance, sig), signal);
    },
    adoptSession: auth.adoptSession,
    getUser: auth.getUser,
    getDisplayUser: auth.getDisplayUser,
    subscribe: auth.subscribe,
    catalog: async (parent) => {
      const state = auth.requireAccount();
      const signal = withLifetime(state.lifetime, parent);
      return await whenActive(state, async () => await state.session.catalog.load(signal));
    },
    enter: async (ref, options) => {
      const state = auth.requireAccount();
      const current = registry.get(ref);
      if (current !== undefined && isAccountUser(state.session.user, current.user)) {
        return;
      }
      const existing = state.openings.get(ref.contestId);
      if (existing !== undefined) {
        await existing;
        return;
      }
      const pending = register(state, ref, {
        epoch: registry.logoutEpoch(ref),
        ...(options?.retryCatalogStatus !== undefined && {
          retryCatalogStatus: options.retryCatalogStatus,
        }),
      });
      state.openings.set(ref.contestId, pending);
      await pending;
    },
    renew: async (ref, options) =>
      await open(auth.requireAccount(), ref, {
        ...(options !== undefined && { options }),
        shouldExpireOnSessionExpired: false,
      }),
    signOut: auth.signOut,
    dispose: auth.dispose,
  };
};
