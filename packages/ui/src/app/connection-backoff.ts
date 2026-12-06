export type ConnectionEnvironment = {
  readonly isHidden: () => boolean;
  readonly onOnline: (handler: () => void) => () => void;
  readonly onOffline: (handler: () => void) => () => void;
  readonly onVisibilityChange: (handler: () => void) => () => void;
};

export type BackoffConfig = {
  readonly initialDelayMs: number;
  readonly maxDelayMs: number;
  readonly jitterRatio: number;
  readonly random: () => number;
};

const noopUnsubscribe = (): void => undefined;

export const createBrowserEnvironment = (): ConnectionEnvironment => {
  const hasWindow = "window" in globalThis;
  const hasDocument = "document" in globalThis;

  return {
    isHidden: () => (hasDocument ? globalThis.document.hidden : false),
    onOnline: (handler) => {
      if (!hasWindow) {
        return noopUnsubscribe;
      }
      globalThis.window.addEventListener("online", handler);
      return () => {
        globalThis.window.removeEventListener("online", handler);
      };
    },
    onOffline: (handler) => {
      if (!hasWindow) {
        return noopUnsubscribe;
      }
      globalThis.window.addEventListener("offline", handler);
      return () => {
        globalThis.window.removeEventListener("offline", handler);
      };
    },
    onVisibilityChange: (handler) => {
      if (!hasDocument) {
        return noopUnsubscribe;
      }
      globalThis.document.addEventListener("visibilitychange", handler);
      return () => {
        globalThis.document.removeEventListener("visibilitychange", handler);
      };
    },
  };
};

/** Computes an exponential delay capped at maxDelayMs with bounded negative jitter. */
export const computeBackoffDelay = (attempt: number, config: BackoffConfig): number => {
  const clampedAttempt = Math.max(0, attempt);
  const base = Math.min(config.maxDelayMs, config.initialDelayMs * 2 ** clampedAttempt);
  const ratio = Math.min(1, Math.max(0, config.jitterRatio));
  const spread = base * ratio;
  const factor = Math.min(1, Math.max(0, config.random()));
  return Math.round(Math.min(config.maxDelayMs, Math.max(0, base - spread + spread * factor)));
};

export type ProbeTracker = {
  readonly startProbe: (timeoutMs: number) => AbortController | null;
  readonly finishProbe: (controller: AbortController) => void;
  readonly abortActiveProbe: () => void;
};

export const createProbeTracker = (): ProbeTracker => {
  let probeTimer: null | ReturnType<typeof setTimeout> = null;
  let activeProbe: AbortController | null = null;

  const clearProbeTimer = (): void => {
    if (probeTimer === null) {
      return;
    }
    clearTimeout(probeTimer);
    probeTimer = null;
  };

  return {
    startProbe: (timeoutMs) => {
      if (activeProbe !== null) {
        return null;
      }
      const controller = new AbortController();
      activeProbe = controller;
      probeTimer = setTimeout(() => {
        controller.abort();
      }, timeoutMs);
      return controller;
    },
    finishProbe: (controller) => {
      clearProbeTimer();
      if (activeProbe === controller) {
        activeProbe = null;
      }
    },
    abortActiveProbe: () => {
      clearProbeTimer();
      if (activeProbe === null) {
        return;
      }
      activeProbe.abort();
      activeProbe = null;
    },
  };
};
