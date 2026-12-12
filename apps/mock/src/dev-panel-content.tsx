import type {
  DevAuthFault,
  DevDeadlineMode,
  DevDepthOverride,
  DevLocalRunMode,
  DevTweaks,
  DevTweaksStore,
  DevVerdictOverride,
} from "./dev-tweaks.ts";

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

const LATENCY_OPTIONS: readonly PillOption<`${DevTweaks["latencyMs"]}`>[] = [
  { value: "0", label: "0 мс" },
  { value: "600", label: "600 мс" },
  { value: "1500", label: "1.5 с" },
];

const AUTH_FAULT_OPTIONS: readonly PillOption<DevAuthFault>[] = [
  { value: "none", label: "Нет" },
  { value: "rateLimited", label: "429 лимит" },
  { value: "captcha", label: "Капча" },
];

const DEADLINE_OPTIONS: readonly PillOption<DevDeadlineMode>[] = [
  { value: "open", label: "Идёт" },
  { value: "day", label: "< суток" },
  { value: "hour", label: "< часа" },
  { value: "closed", label: "Истёк" },
  { value: "off", label: "Выкл" },
];

const DEPTH_OPTIONS: readonly PillOption<DevDepthOverride>[] = [
  { value: "server", label: "Сервер" },
  { value: "testData", label: "Полный" },
  { value: "tests", label: "Сокращённый" },
  { value: "verdict", label: "Закрытый" },
];

const VERDICT_OPTIONS: readonly PillOption<DevVerdictOverride>[] = [
  { value: "server", label: "Сервер" },
  { value: "PR", label: "PR" },
  { value: "PENDING", label: "PENDING" },
  { value: "SV", label: "SV" },
  { value: "DQ", label: "DQ" },
];

const LOCAL_RUN_OPTIONS: readonly PillOption<DevLocalRunMode>[] = [
  { value: "auto", label: "По коду" },
  { value: "ce", label: "CE" },
  { value: "tl", label: "TL" },
  { value: "rt", label: "RT" },
  { value: "error", label: "Сбой" },
  { value: "off", label: "Нет раннера" },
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
}) => (
  <section className="flex flex-col gap-3">
    <ToggleRow
      isChecked={tweaks.offline}
      label="Нет сети"
      onToggle={() => {
        store.set({ offline: !tweaks.offline });
      }}
    />
    <ToggleRow
      isChecked={tweaks.submitOutcomeUnknown}
      label="Неизвестный исход отправки"
      onToggle={() => {
        store.set({ submitOutcomeUnknown: !tweaks.submitOutcomeUnknown });
      }}
    />
    <ToggleRow
      isChecked={tweaks.expireSession}
      label="Сессия истекла (войти при следующей отправке)"
      onToggle={() => {
        store.set({ expireSession: !tweaks.expireSession });
      }}
    />
    <PillGroup
      label="Задержка ответов"
      onChange={(raw) => {
        const latencyMs = LATENCY_MAP[raw];
        if (latencyMs !== undefined) {
          store.set({ latencyMs });
        }
      }}
      options={LATENCY_OPTIONS}
      value={`${tweaks.latencyMs}`}
    />
    <PillGroup
      label="Ошибка входа"
      onChange={(authFault) => {
        store.set({ authFault });
      }}
      options={AUTH_FAULT_OPTIONS}
      value={tweaks.authFault}
    />
  </section>
);

const FeaturesSection = ({
  store,
  tweaks,
}: {
  readonly store: DevTweaksStore;
  readonly tweaks: DevTweaks;
}) => (
  <section className="flex flex-col gap-3">
    <ToggleRow
      isChecked={tweaks.features.catalog}
      label="Каталог контестов"
      onToggle={() => {
        store.setFeatures({ catalog: !tweaks.features.catalog });
      }}
    />
    <ToggleRow
      isChecked={tweaks.features.demoStandings}
      label="Демонстрационная таблица результатов"
      onToggle={() => {
        store.setFeatures({ demoStandings: !tweaks.features.demoStandings });
      }}
    />
    <ToggleRow
      isChecked={tweaks.features.variant}
      label="Вариант (сужение задач)"
      onToggle={() => {
        store.setFeatures({ variant: !tweaks.features.variant });
      }}
    />
    <PillGroup
      label="Дедлайн контеста"
      onChange={(deadlines) => {
        store.setFeatures({ deadlines });
      }}
      options={DEADLINE_OPTIONS}
      value={tweaks.features.deadlines}
    />
  </section>
);

const RunnerSection = ({
  store,
  tweaks,
}: {
  readonly store: DevTweaksStore;
  readonly tweaks: DevTweaks;
}) => (
  <section className="flex flex-col gap-3">
    <PillGroup
      label="Протокол тестирования"
      onChange={(protocolDepthOverride) => {
        store.set({ protocolDepthOverride });
      }}
      options={DEPTH_OPTIONS}
      value={tweaks.protocolDepthOverride}
    />
    <PillGroup
      label="Редкий вердикт"
      onChange={(verdictOverride) => {
        store.set({ verdictOverride });
      }}
      options={VERDICT_OPTIONS}
      value={tweaks.verdictOverride}
    />
    <PillGroup
      label="Локальный запуск"
      onChange={(localRunMode) => {
        store.set({ localRunMode });
      }}
      options={LOCAL_RUN_OPTIONS}
      value={tweaks.localRunMode}
    />
  </section>
);

/** Controls for the states supported by the live eJudge decorators. */
export const DevPanelContent = ({
  store,
  tweaks,
}: {
  readonly store: DevTweaksStore;
  readonly tweaks: DevTweaks;
}) => (
  <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3.5">
    <RunnerSection store={store} tweaks={tweaks} />
    <FeaturesSection store={store} tweaks={tweaks} />
    <NetworkSection store={store} tweaks={tweaks} />
    <button
      className="bj-press h-7 self-start rounded-md border border-rule px-2 text-caption hover:bg-wash"
      onClick={store.reset}
      type="button"
    >
      Сбросить
    </button>
  </div>
);
