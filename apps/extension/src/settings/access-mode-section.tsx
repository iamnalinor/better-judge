import { browser } from "@wxt-dev/browser";
import { useId, useState } from "react";

import { Button } from "@better-judge/ui";

import type { AccessModeState } from "./use-sites.ts";

import { requestHostAccess } from "../permissions/request-access.ts";
import { ModeCards, type ModeRadioProps } from "../welcome/mode-cards.tsx";
import { type AccessModeOutcome, useAccessModeActions } from "../welcome/use-access-mode.ts";

const outcomeNotice = (outcome: AccessModeOutcome): string => {
  if (outcome.kind === "denied") {
    return "Доступ ко всем сайтам не выдан — действует режим «Вручную».";
  }
  if (outcome.kind === "manual" && !outcome.isRemoved) {
    return "Браузер не дал отозвать доступ ко всем сайтам.";
  }
  return "";
};

const ModeRadio = ({
  accessState,
  actions: { applyBroad, applyManual },
  checked,
  className,
  disabled,
  mode,
  name,
}: ModeRadioProps & {
  readonly accessState: AccessModeState;
  readonly actions: ReturnType<typeof useAccessModeActions>;
}) => {
  if (checked) {
    return (
      <input
        checked
        className={className}
        disabled={disabled}
        name={name}
        readOnly
        type="radio"
        value={mode}
      />
    );
  }
  if (mode === "manual") {
    return (
      <input
        checked={false}
        className={className}
        disabled={disabled}
        name={name}
        onChange={async () => {
          await applyManual("permissions.remove (all sites)");
        }}
        type="radio"
        value={mode}
      />
    );
  }
  return (
    <input
      checked={false}
      className={className}
      disabled={disabled}
      name={name}
      onClick={async () => {
        const decision = requestHostAccess(browser, accessState.allSiteOrigins);
        await applyBroad(mode, decision);
      }}
      readOnly
      type="radio"
      value={mode}
    />
  );
};

export const AccessModeSection = ({
  accessState,
  onBusyChange,
}: {
  readonly accessState: AccessModeState;
  readonly onBusyChange: (isBusy: boolean) => void;
}) => {
  const headingId = useId();
  const [notice, setNotice] = useState("");
  const actions = useAccessModeActions(accessState, {
    onBusyChange,
    onOutcome: (outcome) => {
      setNotice(outcomeNotice(outcome));
    },
  });

  const isDisabled = actions.busy || !accessState.isLoaded;
  const hasDesyncedBroadAccess =
    accessState.isLoaded &&
    accessState.hasBroadPermission &&
    accessState.effectiveMode === "manual";

  return (
    <section aria-labelledby={headingId} className="@container mt-8">
      <h2 className="m-0 text-title2 font-semibold text-ink" id={headingId}>
        Как открывать контесты
      </h2>
      <p className="m-0 mt-1 mb-4 text-footnote text-muted">
        Настройка отдельного сайта ниже важнее общего режима.
      </p>
      <ModeCards
        disabled={isDisabled}
        labelledBy={headingId}
        name="settings-access-mode"
        renderRadio={(props) => (
          <ModeRadio accessState={accessState} actions={actions} {...props} />
        )}
        value={accessState.effectiveMode}
      />
      {hasDesyncedBroadAccess && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="m-0 text-footnote text-muted">
            В браузере остался общий доступ ко всем сайтам.
          </p>
          <Button
            disabled={isDisabled}
            onClick={async () => {
              await actions.applyManual("permissions.remove (all sites)");
            }}
            size="sm"
          >
            Отозвать общий доступ
          </Button>
        </div>
      )}
      {notice !== "" && (
        <p className="m-0 mt-3 text-footnote text-muted" role="status">
          {notice}
        </p>
      )}
    </section>
  );
};
