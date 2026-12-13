import type { QueryClient } from "@tanstack/react-query";

import {
  type Capabilities,
  type ContestProvider,
  type ContestRef,
  type ContestSession,
  type Credentials,
  type CredentialStore,
  type InstanceRef,
  isProviderError,
  type Logger,
  noopLogger,
  providerError,
  type Runner,
  type UserIdentity,
} from "@better-judge/contract";

import { createAccountStore, isAccountUser } from "./account-store.ts";
import {
  type ConnectionEnvironment,
  type ConnectionMonitor,
  createConnectionMonitor,
} from "./connection-monitor.ts";
import { contestQueryKeys, createDefaultQueryClient } from "./query-keys.ts";
import {
  createReauthCoordinator,
  type OnSessionExpired,
  type ReauthCoordinator,
  type ReauthCoordinatorOptions,
} from "./reauth-coordinator.ts";
import { projectErrorForLog } from "./safe-error.ts";
import { createSessionRegistry, type SessionRegistry } from "./session-registry.ts";
import { createSessionRunner, type RunWithSessionOptions } from "./session-runner.ts";
import { finishLogout, preventSilentLogin, type ScopeDeps, sessionScope } from "./session-scope.ts";
import { createToastStore, type ToastStore } from "./toast-store.ts";

export type { RunWithSessionOptions } from "./session-runner.ts";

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
  readonly defaultContestId?: string;
  readonly connectionEnvironment?: ConnectionEnvironment;
};

export type ContestApp = {
  readonly provider: ContestProvider;
  readonly instance: InstanceRef;
  readonly account?: Pick<
    ReturnType<typeof createAccountStore>,
    "catalog" | "enter" | "getUser" | "login" | "restore" | "subscribe"
  >;
  readonly runner?: Runner;
  readonly credentials?: CredentialStore;
  readonly queryClient: QueryClient;
  readonly logger: Logger;
  readonly defaultContestId?: string;
  readonly connection: ConnectionMonitor;
  readonly reauth: ReauthCoordinator;
  readonly toasts: ToastStore;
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
  readonly subscribeSessions: (listener: () => void) => () => void;
  readonly runWithSession: <T>(
    ref: ContestRef,
    task: (session: ContestSession, signal?: AbortSignal) => Promise<T>,
    options?: RunWithSessionOptions,
  ) => Promise<T>;
  readonly dispose: () => void;
};

const buildProbe =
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

type SessionDeps = ScopeDeps & { readonly connection: ConnectionMonitor };

const rejectLogin = async (session: ContestSession, error: Error): Promise<never> => {
  await Promise.allSettled([session.logout(AbortSignal.timeout(6000))]);
  throw error;
};

type SessionActions = {
  readonly registry: SessionRegistry;
  readonly connection: ConnectionMonitor;
  readonly reauth: ReauthCoordinator;
  readonly scope: ReturnType<typeof sessionScope>;
  readonly account: ReturnType<typeof createAccountStore> | undefined;
  readonly logger: Logger;
};

const accountRequired = () =>
  providerError({ kind: "forbidden", retryable: false }, "account sign-in required", {
    reason: "ACCOUNT_REQUIRED",
    userMessage: "Войдите в аккаунт eJudge, чтобы открыть контест.",
  });

const contestLogin =
  (
    provider: ContestProvider,
    { registry, connection, reauth, scope, account }: SessionActions,
  ): ContestApp["login"] =>
  async (ref, credentials, signal) => {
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

const sessionActions = (config: ContestAppConfig, deps: SessionActions) => {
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

const setupSessions = (config: ContestAppConfig, deps: SessionDeps) => {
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
      if (account.getUser() === undefined) {
        throw accountRequired();
      }
      const { retryCatalogStatus } = context;
      return await account.renew(context.ref, {
        ...(signal !== undefined && { signal }),
        ...(retryCatalogStatus !== undefined && { retryCatalogStatus }),
      });
    }
    if (config.onSessionExpired !== undefined) {
      return await config.onSessionExpired(context, signal);
    }
    throw context.error;
  };
  const reauth = createReauthCoordinator({
    provider: config.provider,
    logger,
    acceptModalSession: acceptModalSession(registry),
    ...((account !== undefined || config.onSessionExpired !== undefined) && {
      onSessionExpired: restore,
    }),
    ...(config.credentials !== undefined && { credentials: config.credentials }),
  });
  return { account, reauth, actions: sessionActions(config, { ...deps, account, reauth, scope }) };
};

/** Creates the framework-agnostic Better Judge application store outside React. */
export const createContestApp = (config: ContestAppConfig): ContestApp => {
  const logger = config.logger ?? noopLogger;
  const queryClient = config.queryClient ?? createDefaultQueryClient();
  const registry = createSessionRegistry();
  const connection = createConnectionMonitor({
    probe: buildProbe(config, registry),
    logger,
    ...(config.connectionEnvironment !== undefined && {
      environment: config.connectionEnvironment,
    }),
  });
  const { account, reauth, actions } = setupSessions(config, {
    registry,
    connection,
    logger,
    queryClient,
  });
  const toasts = createToastStore();
  return {
    provider: config.provider,
    instance: config.instance,
    ...(account !== undefined && { account }),
    queryClient,
    logger,
    connection,
    reauth,
    toasts,
    ...actions,
    ...(config.runner !== undefined && { runner: config.runner }),
    ...(config.credentials !== undefined && { credentials: config.credentials }),
    ...(config.defaultContestId !== undefined && { defaultContestId: config.defaultContestId }),
    runWithSession: createSessionRunner({ registry, connection, reauth }),
    dispose: () => {
      account?.dispose();
      connection.dispose();
      reauth.dispose();
      toasts.clear();
      registry.clear();
    },
  };
};
