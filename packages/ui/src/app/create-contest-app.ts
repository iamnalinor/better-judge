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
  type Runner,
  type UserIdentity,
} from "@better-judge/contract";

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
} from "./reauth-coordinator.ts";
import { createSessionRegistry, type SessionRegistry } from "./session-registry.ts";
import { createToastStore, type ToastStore } from "./toast-store.ts";

export type ContestAppConfig = {
  readonly provider: ContestProvider;
  readonly instance: InstanceRef;
  readonly runner?: Runner;
  readonly credentials?: CredentialStore;
  readonly queryClient?: QueryClient;
  readonly logger?: Logger;
  readonly onSessionExpired?: OnSessionExpired;
  readonly defaultContestId?: string;
  readonly connectionEnvironment?: ConnectionEnvironment;
};

export type RunWithSessionOptions = {
  /** Must be set to false for non-idempotent mutations such as submit. */
  readonly retryOnSessionExpired?: boolean;
  readonly signal?: AbortSignal;
};

export type ContestApp = {
  readonly provider: ContestProvider;
  readonly instance: InstanceRef;
  readonly runner?: Runner;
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

const finishLogout = async (
  sessions: readonly ContestSession[],
  deps: { readonly credentials?: CredentialStore; readonly logger: Logger },
  signal?: AbortSignal,
): Promise<void> => {
  for (const session of sessions) {
    try {
      await session.logout(signal);
    } catch (error) {
      deps.logger.warn("Session logout failed", { contestId: session.ref.contestId, error });
    }
  }
  if (deps.credentials === undefined) {
    return;
  }
  try {
    await deps.credentials.preventSilentAccess(signal);
  } catch (error) {
    deps.logger.warn("Credential preventSilentAccess failed", { error });
  }
};

const buildProbe =
  (config: ContestAppConfig, registry: SessionRegistry) =>
  async (signal: AbortSignal): Promise<void> => {
    const firstSession = registry.first();
    if (firstSession !== undefined) {
      await firstSession.status(signal);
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
  };

type RunnerDeps = {
  readonly registry: SessionRegistry;
  readonly connection: ConnectionMonitor;
  readonly reauth: ReauthCoordinator;
};

const recoverSession = async (
  deps: RunnerDeps,
  failure: {
    readonly current: ContestSession;
    readonly error: unknown;
    readonly options?: RunWithSessionOptions;
  },
): Promise<ContestSession> => {
  const { current, error, options } = failure;
  deps.connection.reportNetworkError(error);
  if (!isProviderError(error) || error.kind !== "sessionExpired") {
    throw error;
  }
  const refreshed = await deps.reauth.request(
    { ref: current.ref, user: current.user, error },
    options?.signal,
  );
  deps.registry.set(refreshed);
  if (options?.retryOnSessionExpired === false) {
    throw error;
  }
  return refreshed;
};

const createSessionRunner =
  (deps: RunnerDeps) =>
  async <T>(
    ref: ContestRef,
    task: (session: ContestSession, signal?: AbortSignal) => Promise<T>,
    options?: RunWithSessionOptions,
  ): Promise<T> => {
    const current = deps.registry.get(ref);
    if (current === undefined) {
      throw new Error(`No active session for contest ${ref.contestId}`);
    }
    try {
      const result = await task(current, options?.signal);
      deps.connection.reportSuccess();
      return result;
    } catch (error) {
      const refreshed = await recoverSession(deps, {
        current,
        error,
        ...(options !== undefined && { options }),
      });
      const retried = await task(refreshed, options?.signal);
      deps.connection.reportSuccess();
      return retried;
    }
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
  const reauth = createReauthCoordinator({
    provider: config.provider,
    ...(config.onSessionExpired !== undefined && { onSessionExpired: config.onSessionExpired }),
  });
  const toasts = createToastStore();
  const logoutDeps = {
    logger,
    ...(config.credentials !== undefined && { credentials: config.credentials }),
  };

  return {
    provider: config.provider,
    instance: config.instance,
    queryClient,
    logger,
    connection,
    reauth,
    toasts,
    ...(config.runner !== undefined && { runner: config.runner }),
    ...(config.defaultContestId !== undefined && { defaultContestId: config.defaultContestId }),
    login: async (ref, credentials, signal) => {
      try {
        const session = await config.provider.login(ref, credentials, signal);
        connection.reportSuccess();
        registry.set(session);
        return session.user;
      } catch (error) {
        connection.reportNetworkError(error);
        throw error;
      }
    },
    setSession: registry.set,
    logout: async (ref, signal) => {
      const removed = registry.remove(ref);
      await queryClient.cancelQueries({ queryKey: contestQueryKeys.contestScope(ref) });
      queryClient.removeQueries({ queryKey: contestQueryKeys.contestScope(ref) });
      await finishLogout(removed === undefined ? [] : [removed], logoutDeps, signal);
    },
    logoutAll: async (signal) => {
      const removed = registry.removeAll();
      await queryClient.cancelQueries({ queryKey: contestQueryKeys.all });
      queryClient.removeQueries({ queryKey: contestQueryKeys.all });
      await finishLogout(removed, logoutDeps, signal);
    },
    getSession: registry.get,
    getSessionUser: (ref) => registry.get(ref)?.user,
    getCapabilities: registry.capabilities,
    getSessionVersion: registry.version,
    subscribeSessions: registry.subscribe,
    runWithSession: createSessionRunner({ registry, connection, reauth }),
    dispose: () => {
      connection.dispose();
      reauth.dispose();
      toasts.clear();
      registry.clear();
    },
  };
};
