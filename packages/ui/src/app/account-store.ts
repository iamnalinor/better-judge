import {
  type AccountAccess,
  type AccountSession,
  type ContestRef,
  type ContestSession,
  type Credentials,
  type InstanceRef,
  isProviderError,
  providerError,
  type RetryCatalogStatus,
  type UserIdentity,
} from "@better-judge/contract";

import type { ConnectionMonitor } from "./connection-monitor.ts";

import { createListenerHub } from "./listeners.ts";
import { isSameContestRef, type SessionRegistry } from "./session-registry.ts";

const cancelled = () => new DOMException("Sign-in cancelled", "AbortError");
const signedOut = () =>
  providerError({ kind: "sessionExpired", retryable: false }, "account not signed in");

export const isAccountUser = (account: UserIdentity, candidate: UserIdentity): boolean =>
  account.id === candidate.id && account.login === candidate.login;

type AccountState = {
  readonly session: AccountSession;
  readonly authenticatedUser: UserIdentity;
  readonly lifetime: AbortController;
  readonly openings: Map<string, Promise<void>>;
};

type AccountStore = {
  readonly login: (credentials: Credentials, signal?: AbortSignal) => Promise<void>;
  readonly restore: (signal?: AbortSignal) => Promise<void>;
  readonly getUser: () => undefined | UserIdentity;
  readonly getDisplayUser: () => undefined | UserIdentity;
  readonly subscribe: (listener: () => void) => () => void;
  readonly catalog: AccountSession["catalog"]["load"];
  readonly enter: (ref: ContestRef, retryCatalogStatus?: RetryCatalogStatus) => Promise<void>;
  readonly renew: (
    ref: ContestRef,
    signal?: AbortSignal,
    retryCatalogStatus?: RetryCatalogStatus,
  ) => Promise<ContestSession>;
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

const closeQuietly = (session: AccountSession | ContestSession) =>
  Promise.allSettled([session.logout(AbortSignal.timeout(6000))]);

const withLifetime = (controller: AbortController, parent?: AbortSignal): AbortSignal =>
  parent === undefined ? controller.signal : AbortSignal.any([controller.signal, parent]);

const authenticatedAccount = (session: AccountSession): AccountState => ({
  session,
  authenticatedUser: session.user,
  lifetime: new AbortController(),
  openings: new Map(),
});

const accountAuthentication = ({ clearContests, connection }: AccountDeps) => {
  const events = createListenerHub();
  let active: AccountState | undefined;
  let attempt: AbortController | undefined;

  const detach = (): AccountSession | undefined => {
    const previous = active;
    active = undefined;
    previous?.lifetime.abort();
    events.emit();
    return previous?.session;
  };

  const requireAccount = (): AccountState => {
    if (active === undefined) {
      throw signedOut();
    }
    return active;
  };

  const replacePrevious = async () => {
    const previous = detach();
    const cleared = clearContests();
    if (previous !== undefined) {
      void closeQuietly(previous);
    }
    await cleared;
  };

  const accept = async (session: AccountSession, signal: AbortSignal): Promise<void> => {
    await (signal.aborted ? undefined : replacePrevious());
    if (signal.aborted) {
      await closeQuietly(session);
      throw cancelled();
    }
    connection.reportSuccess();
    active = authenticatedAccount(session);
    events.emit();
  };

  return {
    authenticate: async (
      load: (signal: AbortSignal) => Promise<AccountSession | undefined>,
      parent?: AbortSignal,
    ): Promise<void> => {
      attempt?.abort();
      const controller = new AbortController();
      attempt = controller;
      const signal = withLifetime(controller, parent);
      try {
        signal.throwIfAborted();
        const session = await load(signal);
        if (session !== undefined) {
          await accept(session, signal);
        }
      } catch (error) {
        connection.reportNetworkError(error);
        throw error;
      } finally {
        attempt = attempt === controller ? undefined : attempt;
      }
    },
    requireAccount,
    getUser: () => active?.authenticatedUser,
    getDisplayUser: () => active?.session.user,
    subscribe: events.subscribe,
    isActive: (state: AccountState) => active === state,
    expire: async () => {
      const session = detach();
      if (session !== undefined) {
        await Promise.allSettled([clearContests(), closeQuietly(session)]);
      }
    },
    signOut: async (signal?: AbortSignal) => {
      attempt?.abort();
      await detach()?.logout(signal);
    },
    dispose: () => {
      attempt?.abort();
      detach();
      events.clear();
    },
  };
};

const accountOperations = (
  { instance, registry, connection }: AccountDeps,
  auth: ReturnType<typeof accountAuthentication>,
) => {
  const whenActive = async <T>(state: AccountState, run: () => Promise<T>): Promise<T> => {
    try {
      const result = await run();
      if (!auth.isActive(state)) {
        throw cancelled();
      }
      connection.reportSuccess();
      return result;
    } catch (error) {
      connection.reportNetworkError(error);
      if (auth.isActive(state) && isProviderError(error) && error.kind === "sessionExpired") {
        await auth.expire();
      }
      throw error;
    }
  };

  const open = async (
    state: AccountState,
    ref: ContestRef,
    options?: { readonly signal?: AbortSignal; readonly retryCatalogStatus?: RetryCatalogStatus },
  ) => {
    if (!isSameContestRef(ref, { instance, contestId: ref.contestId })) {
      throw providerError({ kind: "forbidden", retryable: false }, "account instance mismatch");
    }
    const signal = withLifetime(state.lifetime, options?.signal);
    return await whenActive(state, async () => {
      signal.throwIfAborted();
      const session = await state.session.enter(ref.contestId, signal, options?.retryCatalogStatus);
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
    });
  };

  const register = async (
    state: AccountState,
    ref: ContestRef,
    options: { readonly epoch: number; readonly retryCatalogStatus?: RetryCatalogStatus },
  ) => {
    try {
      const session = await open(state, ref, options);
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
    getUser: auth.getUser,
    getDisplayUser: auth.getDisplayUser,
    subscribe: auth.subscribe,
    catalog: async (parent) => {
      const state = auth.requireAccount();
      const signal = withLifetime(state.lifetime, parent);
      return await whenActive(state, async () => await state.session.catalog.load(signal));
    },
    enter: async (ref, retryCatalogStatus) => {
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
        ...(retryCatalogStatus !== undefined && { retryCatalogStatus }),
      });
      state.openings.set(ref.contestId, pending);
      await pending;
    },
    renew: async (ref, signal, retryCatalogStatus) =>
      await open(auth.requireAccount(), ref, {
        ...(signal !== undefined && { signal }),
        ...(retryCatalogStatus !== undefined && { retryCatalogStatus }),
      }),
    signOut: auth.signOut,
    dispose: auth.dispose,
  };
};
