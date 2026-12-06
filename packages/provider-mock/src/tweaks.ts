import type { ProtocolDepth, Verdict } from "@better-judge/contract";

type Features = {
  readonly catalog: boolean;
  readonly standings: boolean;
  readonly customRun: boolean;
  readonly clars: boolean;
  readonly deadlines: boolean;
  readonly variant: boolean;
};

type VerdictScript = {
  readonly verdict: "auto" | Verdict;
  /** Number of successful detail polls until the configured verdict, including at least one RUN. */
  readonly polls: number;
};

export type Tweaks = {
  readonly latencyMs: number;
  readonly offline: boolean;
  readonly sessionExpired: boolean;
  readonly submitOutcomeUnknown: boolean;
  readonly loginOutcome: "captcha" | "net" | "ok" | "wrong";
  readonly verdictScript: VerdictScript;
  readonly features: Features;
  readonly protocolDepth: ProtocolDepth;
  readonly testData: "full" | "selective";
  readonly checker: boolean;
  readonly history: "none" | "seed";
  readonly deadline: "closed" | "day" | "hour" | "open";
  readonly scoring: "count" | "points";
  readonly penalty: boolean;
  readonly numbering: "digits" | "letters";
};

type TweaksPatch = Partial<Omit<Tweaks, "features" | "verdictScript">> & {
  readonly features?: Partial<Features>;
  readonly verdictScript?: Partial<VerdictScript>;
};

export type TweaksStore = {
  readonly get: () => Tweaks;
  readonly getHistoryRevision: () => number;
  readonly reset: () => void;
  readonly update: (patch: TweaksPatch) => void;
  readonly subscribe: (listener: () => void, phase?: "session" | "ui") => () => void;
};

const DEFAULTS: Tweaks = {
  latencyMs: 0,
  offline: false,
  sessionExpired: false,
  submitOutcomeUnknown: false,
  loginOutcome: "ok",
  verdictScript: { verdict: "auto", polls: 3 },
  features: {
    catalog: true,
    standings: true,
    customRun: true,
    clars: true,
    deadlines: true,
    variant: true,
  },
  protocolDepth: "testData",
  testData: "full",
  checker: true,
  history: "seed",
  deadline: "open",
  scoring: "count",
  penalty: false,
  numbering: "digits",
};

const applyPatch = (current: Tweaks, patch: TweaksPatch): Tweaks => {
  const script = { ...current.verdictScript, ...patch.verdictScript };
  const verdict = script.verdict === "auto" ? script.verdict : Object.freeze({ ...script.verdict });
  const polls = Number.isFinite(script.polls)
    ? Math.max(2, Math.ceil(script.polls))
    : current.verdictScript.polls;
  return Object.freeze({
    ...current,
    ...patch,
    latencyMs: Number.isFinite(patch.latencyMs)
      ? Math.min(2_147_483_647, Math.max(0, patch.latencyMs ?? 0))
      : current.latencyMs,
    features: Object.freeze({ ...current.features, ...patch.features }),
    verdictScript: Object.freeze({ verdict, polls }),
  });
};

export const createTweaksStore = (initial: TweaksPatch = {}): TweaksStore => {
  let current = applyPatch(DEFAULTS, initial);
  let historyRevision = 0;
  const listeners = { session: new Set<() => void>(), ui: new Set<() => void>() };
  const notify = (): void => {
    const pending = [...listeners.session, ...listeners.ui];
    for (const listener of pending) {
      listener();
    }
  };
  return {
    get: () => current,
    getHistoryRevision: () => historyRevision,
    reset: () => {
      current = applyPatch(DEFAULTS, {});
      historyRevision += 1;
      notify();
    },
    update: (patch) => {
      const next = applyPatch(current, patch);
      if (next.history !== current.history) {
        historyRevision += 1;
      }
      current = next;
      notify();
    },
    subscribe: (listener, phase = "ui") => {
      const subscribers = listeners[phase];
      subscribers.add(listener);
      return () => {
        subscribers.delete(listener);
      };
    },
  };
};
