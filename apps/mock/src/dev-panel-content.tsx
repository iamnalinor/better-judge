import type {
  DevAuthFault,
  DevDeadlineMode,
  DevDepthOverride,
  DevLocalRunMode,
  DevTweaks,
  DevTweaksStore,
  DevVerdictOverride,
} from "./dev-tweaks.ts";

import { type AppMessages, useAppMessages } from "./messages.ts";

type PillOption<T extends string> = {
  readonly value: T;
  readonly label: string;
};

type PillGroupProps<T extends string> = {
  readonly label: string;
  readonly value: T;
  readonly options: readonly PillOption<T>[];
  readonly onChange: (value: T) => void;
};

const PillGroup = <T extends string>({ label, onChange, options, value }: PillGroupProps<T>) => (
  <div className="flex flex-col gap-1">
    <div className="text-caption text-muted">{label}</div>
    <div className="flex flex-wrap gap-1">
      {options.map((opt) => {
        const isActive = opt.value === value;
        return (
          <button
            aria-pressed={isActive}
            className={
              isActive
                ? "bj-press h-7 rounded-md border border-ink bg-ink px-2 text-caption font-semibold text-paper"
                : "bj-press h-7 rounded-md border border-rule bg-card px-2 text-caption text-ink hover:bg-wash"
            }
            key={opt.value}
            onClick={() => {
              onChange(opt.value);
            }}
            type="button"
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  </div>
);

type ToggleRowProps = {
  readonly label: string;
  readonly isChecked: boolean;
  readonly onToggle: () => void;
};

const ToggleRow = ({ isChecked, label, onToggle }: ToggleRowProps) => (
  <label className="flex cursor-pointer items-center gap-2 rounded-md border border-rule bg-card px-2.5 py-2 text-caption text-ink select-none hover:bg-wash">
    <input
      checked={isChecked}
      className="size-3.5 shrink-0 cursor-pointer accent-ink"
      onChange={onToggle}
      type="checkbox"
    />
    <span className="leading-snug">{label}</span>
  </label>
);

const latencyOptions = (m: AppMessages): readonly PillOption<`${DevTweaks["latencyMs"]}`>[] => [
  { value: "0", label: m.noDelay },
  { value: "600", label: m.mediumDelay },
  { value: "1500", label: m.longDelay },
];

const authFaultOptions = (m: AppMessages): readonly PillOption<DevAuthFault>[] => [
  { value: "none", label: m.none },
  { value: "rateLimited", label: m.rateLimit },
  { value: "captcha", label: m.captchaLabel },
];

const deadlineOptions = (m: AppMessages): readonly PillOption<DevDeadlineMode>[] => [
  { value: "open", label: m.active },
  { value: "day", label: m.dayLeft },
  { value: "hour", label: m.hourLeft },
  { value: "closed", label: m.expired },
  { value: "off", label: m.off },
];

const depthOptions = (m: AppMessages): readonly PillOption<DevDepthOverride>[] => [
  { value: "server", label: m.server },
  { value: "testData", label: m.full },
  { value: "tests", label: m.reduced },
  { value: "verdict", label: m.hidden },
];

const verdictOptions = (m: AppMessages): readonly PillOption<DevVerdictOverride>[] => [
  { value: "server", label: m.server },
  { value: "PR", label: "PR" },
  { value: "PENDING", label: "PENDING" },
  { value: "SV", label: "SV" },
  { value: "DQ", label: "DQ" },
];

const localRunOptions = (m: AppMessages): readonly PillOption<DevLocalRunMode>[] => [
  { value: "auto", label: m.byCode },
  { value: "ce", label: "CE" },
  { value: "tl", label: "TL" },
  { value: "rt", label: "RT" },
  { value: "error", label: m.failure },
  { value: "off", label: m.noRunner },
];

const LATENCY_MAP: Record<string, DevTweaks["latencyMs"]> = {
  "0": 0,
  "600": 600,
  "1500": 1500,
};

const NetworkSection = ({
  store,
  tweaks,
}: {
  readonly store: DevTweaksStore;
  readonly tweaks: DevTweaks;
}) => {
  const m = useAppMessages();
  return (
    <section className="flex flex-col gap-3">
      <ToggleRow
        isChecked={tweaks.offline}
        label={m.offline}
        onToggle={() => {
          store.set({ offline: !tweaks.offline });
        }}
      />
      <ToggleRow
        isChecked={tweaks.submitOutcomeUnknown}
        label={m.unknownSubmission}
        onToggle={() => {
          store.set({ submitOutcomeUnknown: !tweaks.submitOutcomeUnknown });
        }}
      />
      <ToggleRow
        isChecked={tweaks.expireSession}
        label={m.expiredSession}
        onToggle={() => {
          store.set({ expireSession: !tweaks.expireSession });
        }}
      />
      <PillGroup
        label={m.delay}
        onChange={(raw) => {
          const latencyMs = LATENCY_MAP[raw];
          if (latencyMs !== undefined) {
            store.set({ latencyMs });
          }
        }}
        options={latencyOptions(m)}
        value={`${tweaks.latencyMs}`}
      />
      <PillGroup
        label={m.loginError}
        onChange={(authFault) => {
          store.set({ authFault });
        }}
        options={authFaultOptions(m)}
        value={tweaks.authFault}
      />
    </section>
  );
};

const FeaturesSection = ({
  store,
  tweaks,
}: {
  readonly store: DevTweaksStore;
  readonly tweaks: DevTweaks;
}) => {
  const m = useAppMessages();
  return (
    <section className="flex flex-col gap-3">
      <ToggleRow
        isChecked={tweaks.features.catalog}
        label={m.catalog}
        onToggle={() => {
          store.setFeatures({ catalog: !tweaks.features.catalog });
        }}
      />
      <ToggleRow
        isChecked={tweaks.features.demoStandings}
        label={m.demoStandings}
        onToggle={() => {
          store.setFeatures({ demoStandings: !tweaks.features.demoStandings });
        }}
      />
      <ToggleRow
        isChecked={tweaks.features.variant}
        label={m.variant}
        onToggle={() => {
          store.setFeatures({ variant: !tweaks.features.variant });
        }}
      />
      <PillGroup
        label={m.contestDeadline}
        onChange={(deadlines) => {
          store.setFeatures({ deadlines });
        }}
        options={deadlineOptions(m)}
        value={tweaks.features.deadlines}
      />
    </section>
  );
};

const RunnerSection = ({
  store,
  tweaks,
}: {
  readonly store: DevTweaksStore;
  readonly tweaks: DevTweaks;
}) => {
  const m = useAppMessages();
  return (
    <section className="flex flex-col gap-3">
      <PillGroup
        label={m.report}
        onChange={(protocolDepthOverride) => {
          store.set({ protocolDepthOverride });
        }}
        options={depthOptions(m)}
        value={tweaks.protocolDepthOverride}
      />
      <PillGroup
        label={m.rareVerdict}
        onChange={(verdictOverride) => {
          store.set({ verdictOverride });
        }}
        options={verdictOptions(m)}
        value={tweaks.verdictOverride}
      />
      <PillGroup
        label={m.localRun}
        onChange={(localRunMode) => {
          store.set({ localRunMode });
        }}
        options={localRunOptions(m)}
        value={tweaks.localRunMode}
      />
    </section>
  );
};

/** Controls for the states supported by the live eJudge decorators. */
export const DevPanelContent = ({
  store,
  tweaks,
}: {
  readonly store: DevTweaksStore;
  readonly tweaks: DevTweaks;
}) => {
  const m = useAppMessages();
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3.5">
      <RunnerSection store={store} tweaks={tweaks} />
      <FeaturesSection store={store} tweaks={tweaks} />
      <NetworkSection store={store} tweaks={tweaks} />
      <button
        className="bj-press h-7 self-start rounded-md border border-rule px-2 text-caption hover:bg-wash"
        onClick={store.reset}
        type="button"
      >
        {m.reset}
      </button>
    </div>
  );
};
