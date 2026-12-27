import type { QueryClient } from "@tanstack/react-query";

import {
  type ContestProvider,
  type ContestRef,
  type ContestSession,
  type CredentialStore,
  type InstanceRef,
  type Logger,
  noopLogger,
  type Runner,
} from "@better-judge/contract";

import type { AccountStore } from "./account-store.ts";
import type { ReauthCoordinator } from "./reauth-coordinator.ts";

import { type ConnectionMonitor, createConnectionMonitor } from "./connection-monitor.ts";
import {
  buildProbe,
  type ContestAppConfig,
  type SessionActionSet,
  setupSessions,
} from "./contest-app-sessions.ts";
import { createDefaultQueryClient } from "./query-keys.ts";
import { createSessionRegistry } from "./session-registry.ts";
import { createSessionRunner, type RunWithSessionOptions } from "./session-runner.ts";
import { createToastStore, type ToastStore } from "./toast-store.ts";

export type { ContestAppConfig } from "./contest-app-sessions.ts";
export type { RunWithSessionOptions } from "./session-runner.ts";

export type ContestApp = SessionActionSet & {
  readonly provider: ContestProvider;
  readonly instance: InstanceRef;
  readonly account?: Pick<
    AccountStore,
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
  readonly runWithSession: <T>(
    ref: ContestRef,
    task: (session: ContestSession, signal?: AbortSignal) => Promise<T>,
    options?: RunWithSessionOptions,
  ) => Promise<T>;
  readonly dispose: () => void;
};

/**
Creates the framework-agnostic Better Judge application store outside React. Call `dispose()` on
unmount to release sessions and listeners. The host owns the runner and query client it supplies.
*/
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
