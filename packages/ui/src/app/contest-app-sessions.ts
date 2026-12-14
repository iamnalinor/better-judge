import type { QueryClient } from "@tanstack/react-query";

import {
  type AccountSession,
  type Capabilities,
  type ContestProvider,
  type ContestRef,
  type ContestSession,
  type Credentials,
  type CredentialStore,
  type InstanceRef,
  isProviderError,
  type Logger,
  providerError,
  type Runner,
  type UserIdentity,
} from "@better-judge/contract";

import type { ConnectionEnvironment, ConnectionMonitor } from "./connection-monitor.ts";
import type { SessionRegistry } from "./session-registry.ts";

import { type AccountStore, createAccountStore, isAccountUser } from "./account-store.ts";
import { contestQueryKeys } from "./query-keys.ts";
import {
  createReauthCoordinator,
  type OnSessionExpired,
  type ReauthCoordinator,
  type ReauthCoordinatorOptions,
} from "./reauth-coordinator.ts";
import { projectErrorForLog } from "./safe-error.ts";
import { finishLogout, preventSilentLogin, type ScopeDeps, sessionScope } from "./session-scope.ts";

export type ContestAppConfig = {
  readonly provider: ContestProvider;
  readonly instance: InstanceRef;
  readonly runner?: Runner;
  /** The host's password manager; without it sign-ins are never offered to the browser. */
  readonly credentials?: CredentialStore;
  readonly queryClient?: QueryClient;
  readonly logger?: Logger;
  /**
Tries to restore an expired session using saved credentials. When it rejects with
`sessionExpired`, the re-authentication dialog opens for the same event instead.
*/
  readonly onSessionExpired?: OnSessionExpired;
  /**
Tries to restore an expired account session silently using saved credentials before opening the re-auth modal.
*/
  readonly onAccountExpired?: (
    expiry: { readonly instance: InstanceRef; readonly user?: UserIdentity },
    signal?: AbortSignal,
  ) => Promise<AccountSession>;
  readonly defaultContestId?: string;
  readonly connectionEnvironment?: ConnectionEnvironment;
};

export type SessionDeps = ScopeDeps & { readonly connection: ConnectionMonitor };

type SessionActions = {
  readonly registry: SessionRegistry;
  readonly connection: ConnectionMonitor;
  readonly reauth: ReauthCoordinator;
  readonly scope: ReturnType<typeof sessionScope>;
  readonly account: AccountStore | undefined;
  readonly logger: Logger;
};

export const buildProbe =
  (config: ContestAppConfig, registry: SessionRegistry) =>
  async (signal: AbortSignal): Promise<void> => {
    try {
      const firstSession = registry.first();
      if (firstSession !== undefined) {
        await firstSession.status({ signal });
        registry.refreshCapabilities(firstSession.ref);
        return;
      }
      if (config.defaultContestId !== undefined) {
        await config.provider.contestInfo(
          { instance: config.instance, contestId: config.defaultContestId },
          signal,
        );
        return;
      }
      await config.provider.probe(config.instance, signal);
    } catch (error) {
      // A server-side session rejection already confirms that the endpoint is reachable.
      if (!isProviderError(error) || error.kind !== "sessionExpired") {
        throw error;
      }
    }
  };

const acceptModalSession =
  (registry: SessionRegistry): NonNullable<ReauthCoordinatorOptions["acceptModalSession"]> =>
  ({ ref, sessionVersion }, session) => {
    if (sessionVersion === undefined) {
      return true;
    }
    if (registry.version(ref) !== sessionVersion) {
      return false;
    }
    registry.set(session);
    return true;
  };

const rejectLogin = async (session: ContestSession, error: Error): Promise<never> => {
  await Promise.allSettled([session.logout(AbortSignal.timeout(6000))]);
  throw error;
};

const accountRequired = () =>
  providerError({ kind: "forbidden", retryable: false }, "account sign-in required", {
    reason: "ACCOUNT_REQUIRED",
    userMessage: "Войди в аккаунт eJudge, чтобы открыть контест.",
  });

const contestLogin =
  (provider: ContestProvider, { registry, connection, reauth, scope, account }: SessionActions) =>
  async (
    ref: ContestRef,
    credentials: Credentials,
    signal?: AbortSignal,
  ): Promise<UserIdentity> => {
    if (account !== undefined) {
      throw accountRequired();
    }
    const epoch = () => `${scope.getGeneration()}:${registry.logoutEpoch(ref)}`;
    const started = epoch();
    try {
      const session = await provider.login(ref, credentials, signal);
      if (started !== epoch() || signal?.aborted === true) {
        return await rejectLogin(session, new DOMException("Sign-in cancelled", "AbortError"));
      }
      connection.reportSuccess();
      registry.set(session);
      reauth.invalidate(ref);
      return session.user;
    } catch (error) {
      connection.reportNetworkError(error);
      throw error;
    }
  };

export type SessionActionSet = {
  readonly login: (
    ref: ContestRef,
    credentials: Credentials,
    signal?: AbortSignal,
  ) => Promise<UserIdentity>;
  readonly setSession: (session: ContestSession) => void;
  readonly logout: (ref: ContestRef, signal?: AbortSignal) => Promise<void>;
  readonly logoutAll: (signal?: AbortSignal) => Promise<void>;
  readonly getSession: (ref: ContestRef, userId?: string) => ContestSession | undefined;
  readonly getSessionUser: (ref: ContestRef) => undefined | UserIdentity;
  readonly getActiveUser: () => undefined | UserIdentity;
  readonly getCapabilities: (ref: ContestRef) => Capabilities | undefined;
  readonly getSessionVersion: (ref: ContestRef) => number;
  readonly getLogoutEpoch: (ref: ContestRef) => number;
  readonly subscribeSessions: (listener: () => void) => () => void;
};

const sessionActions = (config: ContestAppConfig, deps: SessionActions): SessionActionSet => {
  const { registry, reauth, scope, account, logger } = deps;
  const logoutDeps = {
    logger,
    ...(config.credentials !== undefined && { credentials: config.credentials }),
  };
  return {
    login: contestLogin(config.provider, deps),
    setSession: (session: ContestSession) => {
      const user = account?.getUser();
      if (account !== undefined && (user === undefined || !isAccountUser(user, session.user))) {
        return;
      }
      registry.set(session);
      reauth.invalidate(session.ref);
    },
    logout: async (ref: ContestRef, signal?: AbortSignal) => {
      const prevention = preventSilentLogin(logoutDeps, signal);
      const removed = registry.remove(ref);
      reauth.invalidate(ref);
      await scope.clearQueries(contestQueryKeys.contestScope(ref));
      await Promise.all([
        prevention,
        finishLogout(removed === undefined ? [] : [removed], deps, signal),
      ]);
    },
    logoutAll: async (signal?: AbortSignal) => {
      // Detaching the account can mount the login form before any network logout finishes.
      const prevention = preventSilentLogin(logoutDeps, signal);
      const closing = Promise.allSettled([account?.signOut(signal)]);
      const removed = scope.removeAll();
      await scope.clearQueries(contestQueryKeys.all);
      await Promise.all([prevention, finishLogout(removed, deps, signal)]);
      const [closed] = await closing;
      if (closed.status === "rejected") {
        logger.warn("Account logout failed", { error: projectErrorForLog(closed.reason) });
      }
    },
    getSession: registry.get,
    getSessionUser: (ref: ContestRef) => registry.get(ref)?.user,
    getActiveUser: () => account?.getDisplayUser() ?? registry.first()?.user,
    getCapabilities: registry.capabilities,
    getSessionVersion: registry.version,
    getLogoutEpoch: registry.logoutEpoch,
    subscribeSessions: (listener: () => void) => {
      const offSessions = registry.subscribe(listener);
      const offAccount = account?.subscribe(listener);
      return () => {
        offSessions();
        offAccount?.();
      };
    },
  };
};

const restoreAccountContest = async (
  { account, config }: { readonly account: AccountStore; readonly config: ContestAppConfig },
  context: Parameters<OnSessionExpired>[0],
  signal: AbortSignal | undefined,
): Promise<ContestSession> => {
  const activeUser = account.getUser();
  if (activeUser === undefined) {
    throw accountRequired();
  }
  const enterOptions = {
    ...(signal !== undefined && { signal }),
    ...(context.retryCatalogStatus !== undefined && {
      retryCatalogStatus: context.retryCatalogStatus,
    }),
  };
  try {
    return await account.renew(context.ref, enterOptions);
  } catch (error) {
    if (
      isProviderError(error) &&
      error.kind === "sessionExpired" &&
      config.onAccountExpired !== undefined
    ) {
      const nextAccount = await config.onAccountExpired(
        { instance: config.instance, user: activeUser },
        signal,
      );
      account.adoptSession(nextAccount);
      return await account.renew(context.ref, enterOptions);
    }
    throw error;
  }
};

export const setupSessions = (
  config: ContestAppConfig,
  deps: SessionDeps,
): {
  readonly account: AccountStore | undefined;
  readonly reauth: ReauthCoordinator;
  readonly actions: SessionActionSet;
} => {
  const { registry, connection, logger } = deps;
  const scope = sessionScope(deps, () => {
    reauth.invalidate();
  });
  const access = config.provider.account;
  const account =
    access === undefined
      ? undefined
      : createAccountStore({
          access,
          instance: config.instance,
          connection,
          registry,
          clearContests: scope.reset,
        });
  const restore: OnSessionExpired = async (context, signal) => {
    if (account !== undefined) {
      return await restoreAccountContest({ account, config }, context, signal);
    }
    if (config.onSessionExpired !== undefined) {
      return await config.onSessionExpired(context, signal);
    }
    throw context.error;
  };
  const modalSignIn =
    account === undefined || access === undefined
      ? undefined
      : async (
          context: Parameters<OnSessionExpired>[0],
          credentials: Credentials,
          signal?: AbortSignal,
        ): Promise<ContestSession> => {
          const nextAccount = await access.login(config.instance, credentials, signal);
          account.adoptSession(nextAccount);
          return await account.renew(context.ref, {
            ...(signal !== undefined && { signal }),
            ...(context.retryCatalogStatus !== undefined && {
              retryCatalogStatus: context.retryCatalogStatus,
            }),
          });
        };
  const reauth = createReauthCoordinator({
    provider: config.provider,
    logger,
    acceptModalSession: acceptModalSession(registry),
    ...(modalSignIn !== undefined && { signIn: modalSignIn }),
    ...((account !== undefined || config.onSessionExpired !== undefined) && {
      onSessionExpired: restore,
    }),
    ...(config.credentials !== undefined && { credentials: config.credentials }),
  });
  return { account, reauth, actions: sessionActions(config, { ...deps, account, reauth, scope }) };
};
