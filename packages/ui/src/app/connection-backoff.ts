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
  const maxDelayMs = Math.max(0, config.maxDelayMs);
  const base = Math.min(maxDelayMs, config.initialDelayMs * 2 ** clampedAttempt);
  const ratio = Math.min(1, Math.max(0, config.jitterRatio));
  const spread = base * ratio;
  const factor = Math.min(1, Math.max(0, config.random()));
  return Math.round(Math.min(maxDelayMs, Math.max(0, base - spread + spread * factor)));
};

export type ProbeHandle = {
  readonly controller: AbortController;
  readonly isActive: () => boolean;
  readonly finish: () => void;
};

export type ProbeTracker = {
  readonly startProbe: (timeoutMs: number, onTimeout: () => void) => null | ProbeHandle;
  readonly abortActiveProbe: () => void;
};

export const createProbeTracker = (): ProbeTracker => {
  let active: null | {
    readonly controller: AbortController;
    readonly clearTimer: () => void;
  } = null;

  return {
    startProbe: (timeoutMs, onTimeout) => {
      if (active !== null) {
        return null;
      }
      const controller = new AbortController();
      let timer: null | ReturnType<typeof setTimeout> = setTimeout(() => {
        timer = null;
        active = null;
        controller.abort();
        onTimeout();
      }, timeoutMs);
      const clearTimer = (): void => {
        if (timer === null) {
          return;
        }
        clearTimeout(timer);
        timer = null;
      };
      const entry = { controller, clearTimer };
      active = entry;
      return {
        controller,
        isActive: () => active === entry,
        finish: () => {
          clearTimer();
          if (active === entry) {
            active = null;
          }
        },
      };
    },
    abortActiveProbe: () => {
      if (active === null) {
        return;
      }
      const current = active;
      active = null;
      current.clearTimer();
      current.controller.abort();
    },
  };
};
