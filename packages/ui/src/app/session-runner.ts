import {
  type ContestRef,
  type ContestSession,
  isProviderError,
  type ProviderError,
  type RetryCatalogStatus,
} from "@better-judge/contract";

import type { ConnectionMonitor } from "./connection-monitor.ts";
import type { ReauthCoordinator } from "./reauth-coordinator.ts";

import { isSameContestRef, type SessionRegistry } from "./session-registry.ts";

export type RunWithSessionOptions = {
  /** A separate publication may succeed entirely from cache, even when the judge is offline. */
  readonly source?: "judge" | "publication";
  /**
  Explicit opt-in for idempotent reads only; defaults to false so mutations such as submit never
  auto-retry. A function is asked once the session has expired.
  */
  readonly retryOnSessionExpired?: (() => boolean) | boolean;
  readonly retryCatalogStatus?: RetryCatalogStatus;
  readonly signal?: AbortSignal;
};

type RunnerDeps = {
  readonly registry: SessionRegistry;
  readonly connection: ConnectionMonitor;
  readonly reauth: ReauthCoordinator;
};

type SessionSnapshot = {
  readonly session: ContestSession;
  readonly version: number;
  readonly logoutEpoch: number;
};

const isMatchingSessionIdentity = (candidate: ContestSession, original: ContestSession): boolean =>
  candidate.user.id === original.user.id && isSameContestRef(candidate.ref, original.ref);

const readUnloggedSession = (
  registry: SessionRegistry,
  started: SessionSnapshot,
): ContestSession | null =>
  registry.logoutEpoch(started.session.ref) === started.logoutEpoch
    ? (registry.get(started.session.ref) ?? null)
    : null;

const resolveAfterRefresh = (
  registry: SessionRegistry,
  started: SessionSnapshot,
  candidate: ContestSession,
): ContestSession | null => {
  if (!isMatchingSessionIdentity(candidate, started.session)) {
    return null;
  }
  const latest = readUnloggedSession(registry, started);
  if (latest === null) {
    return null;
  }
  if (latest === started.session) {
    registry.set(candidate);
    return candidate;
  }
  return isMatchingSessionIdentity(latest, started.session) ? latest : null;
};

const obtainRefreshedSession = async (
  deps: RunnerDeps,
  context: {
    readonly started: SessionSnapshot;
    readonly latest: ContestSession;
    readonly error: ProviderError;
    readonly options: RunWithSessionOptions | undefined;
  },
): Promise<ContestSession | null> => {
  const { error, latest, options, started } = context;
  if (latest !== started.session) {
    return isMatchingSessionIdentity(latest, started.session) ? latest : null;
  }
  try {
    const candidate = await deps.reauth.request(
      {
        ref: started.session.ref,
        user: started.session.user,
        sessionVersion: started.version,
        error,
        ...(options?.retryCatalogStatus !== undefined && {
          retryCatalogStatus: options.retryCatalogStatus,
        }),
      },
      options?.signal,
    );
    return resolveAfterRefresh(deps.registry, started, candidate);
  } catch (error_) {
    deps.connection.reportNetworkError(error_);
    throw error_;
  }
};

const isRetryOptedIn = (options: RunWithSessionOptions | undefined): boolean => {
  const optIn = options?.retryOnSessionExpired;
  return typeof optIn === "function" ? optIn() : optIn === true;
};

const judgeConnection = (deps: RunnerDeps, options: RunWithSessionOptions | undefined) =>
  options?.source === "publication" ? undefined : deps.connection;

const recoverSession = async (
  deps: RunnerDeps,
  failure: {
    readonly started: SessionSnapshot;
    readonly error: unknown;
    readonly options: RunWithSessionOptions | undefined;
  },
): Promise<void> => {
  const { error, options, started } = failure;
  if (!isProviderError(error) || error.kind !== "sessionExpired") {
    throw error;
  }
  judgeConnection(deps, options)?.reportSuccess();
  const { retryCatalogStatus } = options ?? {};
  const isOptedIn = isRetryOptedIn(options);
  if (!isOptedIn && retryCatalogStatus !== undefined) {
    throw error;
  }
  const latest = readUnloggedSession(deps.registry, started);
  if (latest === null) {
    throw error;
  }
  const refreshed = await obtainRefreshedSession(deps, {
    started,
    latest,
    error,
    options,
  });
  if (refreshed === null || !isOptedIn) {
    throw error;
  }
};

const runRetry = async <T>(
  connection: ConnectionMonitor | undefined,
  task: () => Promise<T>,
): Promise<T> => {
  try {
    const result = await task();
    connection?.reportSuccess();
    return result;
  } catch (error) {
    connection?.reportNetworkError(error);
    throw error;
  }
};

const startSession = (registry: SessionRegistry, ref: ContestRef): SessionSnapshot => {
  const session = registry.get(ref);
  if (session === undefined) {
    throw new Error(`No active session for contest ${ref.contestId}`);
  }
  return { session, version: registry.version(ref), logoutEpoch: registry.logoutEpoch(ref) };
};

export const createSessionRunner =
  (deps: RunnerDeps) =>
  async <T>(
    ref: ContestRef,
    task: (session: ContestSession, signal?: AbortSignal) => Promise<T>,
    options?: RunWithSessionOptions,
  ): Promise<T> => {
    const started = startSession(deps.registry, ref);
    const connection = judgeConnection(deps, options);
    try {
      const result = await task(started.session, options?.signal);
      connection?.reportSuccess();
      return result;
    } catch (error) {
      connection?.reportNetworkError(error);
      await recoverSession(deps, { started, error, options });
      const active = readUnloggedSession(deps.registry, started);
      if (active === null || !isMatchingSessionIdentity(active, started.session)) {
        throw error;
      }
      return await runRetry(connection, () => task(active, options?.signal));
    } finally {
      deps.registry.refreshCapabilities(ref);
    }
  };
