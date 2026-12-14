import {
  type AccountSession,
  type ContestSession,
  providerError,
  type UserIdentity,
} from "@better-judge/contract";

import type { ConnectionMonitor } from "./connection-monitor.ts";

import { createListenerHub } from "./listeners.ts";

export const cancelled = (): DOMException => new DOMException("Sign-in cancelled", "AbortError");

const signedOut = () =>
  providerError({ kind: "sessionExpired", retryable: false }, "account not signed in");

export type AccountState = {
  readonly session: AccountSession;
  readonly authenticatedUser: UserIdentity;
  readonly lifetime: AbortController;
  readonly openings: Map<string, Promise<void>>;
};

export type AccountAuthDeps = {
  readonly connection: ConnectionMonitor;
  readonly clearContests: () => Promise<void>;
};

export const closeQuietly = (session: AccountSession | ContestSession): Promise<unknown> =>
  Promise.allSettled([session.logout(AbortSignal.timeout(6000))]);

export const withLifetime = (controller: AbortController, parent?: AbortSignal): AbortSignal =>
  parent === undefined ? controller.signal : AbortSignal.any([controller.signal, parent]);

const authenticatedAccount = (session: AccountSession): AccountState => ({
  session,
  authenticatedUser: session.user,
  lifetime: new AbortController(),
  openings: new Map(),
});

const loadAuthenticatedSession = async (
  load: (signal: AbortSignal) => Promise<AccountSession | undefined>,
  signal: AbortSignal,
  connection: ConnectionMonitor,
): Promise<AccountSession | undefined> => {
  try {
    signal.throwIfAborted();
    return await load(signal);
  } catch (error) {
    connection.reportNetworkError(error);
    throw error;
  }
};

const requireActiveAccount = (active: AccountState | undefined): AccountState => {
  if (active === undefined) {
    throw signedOut();
  }
  return active;
};

const closeAccountState = (previous: AccountState | undefined): void => {
  previous?.lifetime.abort();
  if (previous !== undefined) {
    void closeQuietly(previous.session);
  }
};

export type AccountAuthentication = {
  readonly authenticate: (
    load: (signal: AbortSignal) => Promise<AccountSession | undefined>,
    parent?: AbortSignal,
  ) => Promise<void>;
  readonly adoptSession: (session: AccountSession) => void;
  readonly requireAccount: () => AccountState;
  readonly getUser: () => undefined | UserIdentity;
  readonly getDisplayUser: () => undefined | UserIdentity;
  readonly subscribe: (listener: () => void) => () => void;
  readonly isActive: (state: AccountState) => boolean;
  readonly expire: () => Promise<void>;
  readonly signOut: (signal?: AbortSignal) => Promise<void>;
  readonly dispose: () => void;
};

export const accountAuthentication = ({
  clearContests,
  connection,
}: AccountAuthDeps): AccountAuthentication => {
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

  const replacePrevious = async (): Promise<void> => {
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
    authenticate: async (load, parent) => {
      attempt?.abort();
      const controller = new AbortController();
      attempt = controller;
      const signal = withLifetime(controller, parent);
      try {
        const session = await loadAuthenticatedSession(load, signal, connection);
        if (session !== undefined) {
          await accept(session, signal);
        }
      } finally {
        attempt = attempt === controller ? undefined : attempt;
      }
    },
    adoptSession: (session) => {
      const previous = active;
      active = authenticatedAccount(session);
      closeAccountState(previous);
      connection.reportSuccess();
      events.emit();
    },
    requireAccount: () => requireActiveAccount(active),
    getUser: () => active?.authenticatedUser,
    getDisplayUser: () => active?.session.user,
    subscribe: events.subscribe,
    isActive: (state) => active === state,
    expire: async () => {
      const session = detach();
      if (session !== undefined) {
        await Promise.allSettled([clearContests(), closeQuietly(session)]);
      }
    },
    signOut: async (signal) => {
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
