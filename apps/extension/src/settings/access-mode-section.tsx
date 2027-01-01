import { browser } from "@wxt-dev/browser";
import { useId, useState } from "react";

import { Button } from "@better-judge/ui";

import type { AccessModeState } from "./use-sites.ts";

import { type AppMessages, useAppMessages } from "../messages.ts";
import { requestHostAccess } from "../permissions/request-access.ts";
import { ModeCards, type ModeRadioProps } from "../welcome/mode-cards.tsx";
import { type AccessModeOutcome, useAccessModeActions } from "../welcome/use-access-mode.ts";

const outcomeNotice = (m: AppMessages, outcome: AccessModeOutcome): string => {
  if (outcome.kind === "denied") {
    return m.manualOnly;
  }
  if (outcome.kind === "manual" && !outcome.isRemoved) {
    return m.revokeFailed;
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
  const m = useAppMessages();
  const headingId = useId();
  const [result, setResult] = useState<AccessModeOutcome>();
  const notice = result === undefined ? "" : outcomeNotice(m, result);
  const actions = useAccessModeActions(accessState, {
    onBusyChange,
    onOutcome: (outcome) => {
      setResult(outcome);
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
        {m.howToOpen}
      </h2>
      <p className="m-0 mt-1 mb-4 text-footnote text-muted">{m.siteOverrides}</p>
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
          <p className="m-0 text-footnote text-muted">{m.stillGranted}</p>
          <Button
            disabled={isDisabled}
            onClick={async () => {
              await actions.applyManual("permissions.remove (all sites)");
            }}
            size="sm"
          >
            {m.revokeAll}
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
