import { X } from "@better-judge/ui";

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
  <div className="space-y-1.5">
    <div className="text-caption font-semibold text-muted">{label}</div>
    <div className="flex flex-wrap gap-1">
      {options.map((opt) => {
        const isActive = opt.value === value;
        return (
          <button
            aria-pressed={isActive}
            className={
              isActive
                ? "bj-press cursor-pointer rounded-md border border-def bg-def px-2 py-1 text-caption font-semibold text-paper"
                : "bj-press cursor-pointer rounded-md border border-rule bg-paper px-2 py-1 text-caption text-ink hover:bg-wash"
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
  <button
    aria-pressed={isChecked}
    className="flex w-full cursor-pointer items-center justify-between rounded-md px-2 py-1.5 text-left text-footnote text-ink transition-colors hover:bg-wash"
    onClick={onToggle}
    type="button"
  >
    <span>{label}</span>
    <span
      className={
        isChecked
          ? "rounded-full bg-def px-2 py-0.5 text-caption font-semibold text-paper"
          : "rounded-full bg-wash px-2 py-0.5 text-caption text-muted"
      }
    >
      {isChecked ? "вкл" : "выкл"}
    </span>
  </button>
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
  { value: "open", label: "5д" },
  { value: "day", label: "14ч" },
  { value: "hour", label: "35м" },
  { value: "closed", label: "Прошёл" },
  { value: "off", label: "Выкл" },
];

const DEPTH_OPTIONS: readonly PillOption<DevDepthOverride>[] = [
  { value: "server", label: "Сервер" },
  { value: "testData", label: "Тесты" },
  { value: "tests", label: "Без данных" },
  { value: "verdict", label: "Вердикт" },
];

const VERDICT_OPTIONS: readonly PillOption<DevVerdictOverride>[] = [
  { value: "server", label: "Сервер" },
  { value: "PR", label: "PR" },
  { value: "PENDING", label: "PENDING" },
  { value: "SV", label: "SV" },
  { value: "DQ", label: "DQ" },
];

const LOCAL_RUN_OPTIONS: readonly PillOption<DevLocalRunMode>[] = [
  { value: "auto", label: "Авто" },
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
  <section className="space-y-2 border-b border-rule pb-3">
    <div className="text-caption font-semibold tracking-wide text-faint uppercase">
      Сеть и сессия
    </div>
    <ToggleRow
      isChecked={tweaks.offline}
      label="Нет связи (offline)"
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
      label="Истечь сессию на следующем запросе"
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
  <section className="space-y-2 border-b border-rule pb-3">
    <div className="text-caption font-semibold tracking-wide text-faint uppercase">
      Функции контеста
    </div>
    <ToggleRow
      isChecked={tweaks.features.catalog}
      label="Каталог контестов"
      onToggle={() => {
        store.setFeatures({ catalog: !tweaks.features.catalog });
      }}
    />
    <ToggleRow
      isChecked={tweaks.features.standings}
      label="Таблица результатов"
      onToggle={() => {
        store.setFeatures({ standings: !tweaks.features.standings });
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
      label="Дедлайны"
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
  <section className="space-y-2">
    <div className="text-caption font-semibold tracking-wide text-faint uppercase">
      Протокол и раннер
    </div>
    <PillGroup
      label="Глубина протокола"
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

type DevPanelContentProps = {
  readonly tweaks: DevTweaks;
  readonly store: DevTweaksStore;
  readonly onClose: () => void;
};

/** Popover contents with grouped fault-injection, feature-toggle, and runner switches. */
export const DevPanelContent = ({ onClose, store, tweaks }: DevPanelContentProps) => (
  <div
    aria-label="Твики разработки"
    className="bj-fade-in mb-2 max-h-[75dvh] w-[min(360px,calc(100vw-24px))] overflow-y-auto rounded-xl border border-rule bg-card p-3.5 shadow-lg"
    role="dialog"
  >
    <div className="mb-3 flex items-center justify-between gap-2 border-b border-rule pb-2">
      <div className="text-subhead font-semibold text-ink">Твики стенда</div>
      <div className="flex items-center gap-1.5">
        <button
          className="cursor-pointer rounded-md px-2 py-1 text-caption text-muted hover:bg-wash hover:text-ink"
          onClick={() => {
            store.reset();
          }}
          type="button"
        >
          Сбросить
        </button>
        <button
          aria-label="Закрыть твики"
          className="hit-44 flex size-7 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-wash hover:text-ink"
          onClick={onClose}
          type="button"
        >
          <X size={14} />
        </button>
      </div>
    </div>

    <div className="space-y-3.5">
      <NetworkSection store={store} tweaks={tweaks} />
      <FeaturesSection store={store} tweaks={tweaks} />
      <RunnerSection store={store} tweaks={tweaks} />
    </div>
  </div>
);
