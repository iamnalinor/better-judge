import type { ProtocolDepth } from "@better-judge/contract";

export type DevDeadlineMode = "closed" | "day" | "hour" | "off" | "open";
export type DevAuthFault = "captcha" | "none" | "rateLimited";
export type DevVerdictOverride = "DQ" | "PENDING" | "PR" | "server" | "SV";
export type DevLocalRunMode = "auto" | "ce" | "error" | "off" | "rt" | "tl";
export type DevDepthOverride = "server" | ProtocolDepth;

export type DevFeatures = {
  readonly catalog: boolean;
  readonly standings: boolean;
  readonly deadlines: DevDeadlineMode;
  readonly variant: boolean;
};

export type DevTweaks = {
  readonly offline: boolean;
  readonly latencyMs: 0 | 600 | 1500;
  readonly submitOutcomeUnknown: boolean;
  readonly authFault: DevAuthFault;
  readonly expireSession: boolean;
  readonly features: DevFeatures;
  readonly protocolDepthOverride: DevDepthOverride;
  readonly verdictOverride: DevVerdictOverride;
  readonly localRunMode: DevLocalRunMode;
};

export type DevTweaksStore = {
  readonly getSnapshot: () => DevTweaks;
  readonly set: (patch: Partial<DevTweaks>) => void;
  readonly setFeatures: (patch: Partial<DevFeatures>) => void;
  readonly reset: () => void;
  readonly subscribe: (listener: () => void) => () => void;
};

export const DEFAULT_DEV_TWEAKS: DevTweaks = {
  offline: false,
  latencyMs: 0,
  submitOutcomeUnknown: false,
  authFault: "none",
  expireSession: false,
  features: {
    catalog: true,
    standings: true,
    deadlines: "open",
    variant: false,
  },
  protocolDepthOverride: "server",
  verdictOverride: "server",
  localRunMode: "auto",
};

/** Counts active non-default dev-workbench overrides for the floating button badge. */
export const countActiveTweaks = (t: DevTweaks): number => {
  const checks = [
    t.offline,
    t.latencyMs !== 0,
    t.submitOutcomeUnknown,
    t.authFault !== "none",
    t.expireSession,
    !t.features.catalog,
    !t.features.standings,
    t.features.deadlines !== DEFAULT_DEV_TWEAKS.features.deadlines,
    t.features.variant,
    t.protocolDepthOverride !== "server",
    t.verdictOverride !== "server",
    t.localRunMode !== "auto",
  ];
  return checks.filter(Boolean).length;
};

/** Abortable delay helper shared by fault injection and local runner simulation. */
export const sleepAbortable = async (ms: number, signal?: AbortSignal): Promise<void> => {
  if (ms <= 0) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      globalThis.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
};

/** Mutable dev-workbench state store compatible with useSyncExternalStore. */
export const createDevTweaksStore = (initial: DevTweaks = DEFAULT_DEV_TWEAKS): DevTweaksStore => {
  let state: DevTweaks = initial;
  const listeners = new Set<() => void>();

  const emit = (): void => {
    for (const listener of listeners) {
      listener();
    }
  };

  return {
    getSnapshot: () => state,
    set: (patch) => {
      state = { ...state, ...patch };
      emit();
    },
    setFeatures: (patch) => {
      state = { ...state, features: { ...state.features, ...patch } };
      emit();
    },
    reset: () => {
      state = initial;
      emit();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};
