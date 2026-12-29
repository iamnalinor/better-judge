import { isProviderError, type Logger, noopLogger, providerError } from "@better-judge/contract";

import {
  type BackoffConfig,
  computeBackoffDelay,
  type ConnectionEnvironment,
  createBrowserEnvironment,
  createProbeTracker,
  type ProbeHandle,
} from "./connection-backoff.ts";
import { createListenerHub } from "./listeners.ts";
import { projectErrorForLog } from "./safe-error.ts";

export {
  computeBackoffDelay,
  type ConnectionEnvironment,
} from "./connection-backoff.ts";

export type ConnectionState = "offline" | "online" | "reconnecting";

export type ConnectionMonitorOptions = {
  readonly probe: (signal: AbortSignal) => Promise<void>;
  readonly initialDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly probeTimeoutMs?: number;
  readonly jitterRatio?: number;
  readonly random?: () => number;
  readonly environment?: ConnectionEnvironment;
  readonly logger?: Logger;
};

export type ConnectionMonitor = {
  readonly getSnapshot: () => ConnectionState;
  readonly getFailureEpoch?: () => number;
  readonly subscribe: (listener: () => void) => () => void;
  readonly reportNetworkError: (error: unknown) => void;
  readonly reportSuccess: (startedEpoch?: number) => void;
  readonly checkNow: () => void;
  readonly dispose: () => void;
};

const DEFAULT_INITIAL_DELAY_MS = 1000;
const DEFAULT_MAX_DELAY_MS = 30_000;
const DEFAULT_PROBE_TIMEOUT_MS = 5000;
const DEFAULT_JITTER_RATIO = 0.2;

const isNetworkFailure = (error: unknown): boolean =>
  isProviderError(error) &&
  error.requestDiagnostic?.source !== "publication" &&
  (error.kind === "offline" || error.kind === "timeout");

type MonitorCore = {
  readonly getState: () => ConnectionState;
  readonly setState: (next: ConnectionState) => void;
  readonly isDisposed: () => boolean;
  readonly markDisposed: () => void;
  readonly getAttempt: () => number;
  readonly resetAttempt: () => void;
  readonly bumpAttempt: () => void;
  readonly hasRetryTimer: () => boolean;
  readonly setRetryTimer: (timer: ReturnType<typeof setTimeout>) => void;
  readonly clearRetryTimer: () => void;
  readonly startProbe: (timeoutMs: number, onTimeout: () => void) => null | ProbeHandle;
  readonly abortActiveProbe: () => void;
  readonly subscribe: (listener: () => void) => () => void;
  readonly clearListeners: () => void;
};

const createMonitorCore = (): MonitorCore => {
  let state: ConnectionState = "online";
  let attempt = 0;
  let isDisposed = false;
  let retryTimer: null | ReturnType<typeof setTimeout> = null;
  const hub = createListenerHub();
  const tracker = createProbeTracker();

  const clearRetryTimer = (): void => {
    if (retryTimer === null) {
      return;
    }
    clearTimeout(retryTimer);
    retryTimer = null;
  };

  return {
    getState: () => state,
    setState: (next) => {
      if (state === next) {
        return;
      }
      state = next;
      hub.emit();
    },
    isDisposed: () => isDisposed,
    markDisposed: () => {
      isDisposed = true;
    },
    getAttempt: () => attempt,
    resetAttempt: () => {
      attempt = 0;
    },
    bumpAttempt: () => {
      attempt += 1;
    },
    hasRetryTimer: () => retryTimer !== null,
    setRetryTimer: (timer) => {
      clearRetryTimer();
      retryTimer = timer;
    },
    clearRetryTimer,
    ...tracker,
    subscribe: hub.subscribe,
    clearListeners: hub.clear,
  };
};

const bindEnvironmentListeners = (
  env: ConnectionEnvironment,
  core: MonitorCore,
  checkNow: () => void,
): (() => void) => {
  const unsubOnline = env.onOnline(() => {
    if (core.isDisposed() || core.getState() === "online") {
      return;
    }
    core.resetAttempt();
    core.setState("reconnecting");
    checkNow();
  });
  const unsubOffline = env.onOffline(() => {
    if (core.isDisposed()) {
      return;
    }
    core.clearRetryTimer();
    core.abortActiveProbe();
    core.setState("offline");
  });
  const unsubVisibility = env.onVisibilityChange(() => {
    if (core.isDisposed()) {
      return;
    }
    if (env.isHidden()) {
      core.clearRetryTimer();
      core.abortActiveProbe();
      return;
    }
    if (core.getState() === "reconnecting") {
      checkNow();
    }
  });
  return () => {
    unsubOnline();
    unsubOffline();
    unsubVisibility();
  };
};

type SchedulerConfig = {
  readonly env: ConnectionEnvironment;
  readonly core: MonitorCore;
  readonly backoff: BackoffConfig;
  readonly probeTimeoutMs: number;
  readonly probe: (signal: AbortSignal) => Promise<void>;
  readonly logger: Logger;
};

const createProbeScheduler = (
  cfg: SchedulerConfig,
): { readonly scheduleNextProbe: () => void; readonly checkNow: () => void } => {
  const { backoff, core, env, logger, probe, probeTimeoutMs } = cfg;

  const scheduleNextProbe = (): void => {
    if (
      core.isDisposed() ||
      core.getState() !== "reconnecting" ||
      env.isHidden() ||
      core.hasRetryTimer()
    ) {
      return;
    }
    const delayMs = computeBackoffDelay(core.getAttempt(), backoff);
    const timer = setTimeout(() => {
      core.clearRetryTimer();
      void runProbe();
    }, delayMs);
    core.setRetryTimer(timer);
  };

  const failProbe = (error: unknown): void => {
    if (core.isDisposed() || core.getState() !== "reconnecting") {
      return;
    }
    logger.debug("Connection probe failed", {
      attempt: core.getAttempt(),
      error: projectErrorForLog(error),
    });
    core.bumpAttempt();
    scheduleNextProbe();
  };

  const runProbe = async (): Promise<void> => {
    if (core.isDisposed() || env.isHidden()) {
      return;
    }
    const activeProbe = core.startProbe(probeTimeoutMs, () => {
      failProbe(
        providerError({ kind: "timeout", retryable: true }, null, { timeoutMs: probeTimeoutMs }),
      );
    });
    if (activeProbe === null) {
      return;
    }
    try {
      await probe(activeProbe.controller.signal);
      if (!core.isDisposed() && activeProbe.isActive()) {
        core.resetAttempt();
        core.setState("online");
      }
    } catch (error) {
      if (activeProbe.isActive()) {
        failProbe(error);
      }
    } finally {
      activeProbe.finish();
    }
  };

  const checkNow = (): void => {
    if (core.isDisposed() || env.isHidden()) {
      return;
    }
    core.clearRetryTimer();
    core.setState("reconnecting");
    void runProbe();
  };

  return { scheduleNextProbe, checkNow };
};

export const createConnectionMonitor = (options: ConnectionMonitorOptions): ConnectionMonitor => {
  const env = options.environment ?? createBrowserEnvironment();
  const logger = options.logger ?? noopLogger;
  const probeTimeoutMs = options.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const backoff: BackoffConfig = {
    initialDelayMs: options.initialDelayMs ?? DEFAULT_INITIAL_DELAY_MS,
    maxDelayMs: options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS,
    jitterRatio: options.jitterRatio ?? DEFAULT_JITTER_RATIO,
    random: options.random ?? Math.random,
  };
  const core = createMonitorCore();
  const { checkNow, scheduleNextProbe } = createProbeScheduler({
    env,
    core,
    backoff,
    probeTimeoutMs,
    probe: options.probe,
    logger,
  });
  const unbindEnv = bindEnvironmentListeners(env, core, checkNow);
  let failureEpoch = 0;

  return {
    getSnapshot: core.getState,
    getFailureEpoch: () => failureEpoch,
    subscribe: core.subscribe,
    reportNetworkError: (error) => {
      if (core.isDisposed() || !isNetworkFailure(error)) {
        return;
      }
      failureEpoch += 1;
      if (core.getState() !== "online") {
        return;
      }
      core.resetAttempt();
      core.setState("reconnecting");
      scheduleNextProbe();
    },
    reportSuccess: (startedEpoch) => {
      if (
        core.isDisposed() ||
        core.getState() === "online" ||
        (startedEpoch !== undefined && startedEpoch !== failureEpoch)
      ) {
        return;
      }
      core.clearRetryTimer();
      core.abortActiveProbe();
      core.resetAttempt();
      core.setState("online");
    },
    checkNow,
    dispose: () => {
      if (core.isDisposed()) {
        return;
      }
      core.markDisposed();
      core.clearRetryTimer();
      core.abortActiveProbe();
      unbindEnv();
      core.clearListeners();
    },
  };
};
