import { browser } from "@wxt-dev/browser";
import { useId, useState } from "react";

import { Button } from "@better-judge/ui";

import type { AccessMode } from "../domain/access-mode.ts";
import type { AccessModeState } from "./use-sites.ts";

import { requestHostAccess } from "../permissions/request-access.ts";
import { ModeCards } from "../welcome/mode-cards.tsx";
import { type AccessModeOutcome, useAccessModeActions } from "../welcome/use-access-mode.ts";

const outcomeNotice = (outcome: AccessModeOutcome): string => {
  if (outcome.kind === "granted") {
    return outcome.mode === "auto"
      ? "Режим «Открывать на любом eJudge» включён."
      : "Режим «Предлагать на любом eJudge» включён.";
  }
  if (outcome.kind === "denied") {
    return "Доступ ко всем сайтам не выдан — действует режим «Вручную».";
  }
  return outcome.isRemoved
    ? "Режим «Вручную» сохранён, доступ ко всем сайтам отозван."
    : "Браузер не дал отозвать доступ ко всем сайтам.";
};

export const AccessModeSection = ({
  accessState,
  onNotice,
}: {
  readonly accessState: AccessModeState;
  readonly onNotice: (text: string) => void;
}) => {
  const headingId = useId();
  const [draft, setDraft] = useState<AccessMode>();
  const { applyBroad, applyManual, busy } = useAccessModeActions(accessState, {
    onOutcome: (outcome) => {
      if (outcome.kind !== "manual" || outcome.isRemoved) {
        setDraft(undefined);
      }
      onNotice(outcomeNotice(outcome));
    },
  });
  const selected = draft ?? accessState.effectiveMode;
  const hasChange = draft !== undefined && draft !== accessState.effectiveMode;

  return (
    <section aria-labelledby={headingId} className="@container mt-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="m-0 text-title2 font-semibold text-ink" id={headingId}>
          Как открывать контесты
        </h2>
        <a
          className="text-footnote text-muted underline underline-offset-2 hover:text-ink"
          href={browser.runtime.getURL("/welcome.html")}
        >
          Открыть приветственную страницу
        </a>
      </div>
      <p className="m-0 mt-1 mb-3 text-footnote text-muted">
        Настройка отдельного сайта ниже важнее общего режима.
      </p>
      <ModeCards
        disabled={busy}
        labelledBy={headingId}
        name="settings-access-mode"
        onChange={setDraft}
        value={selected}
      />
      {hasChange && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {selected === "manual" ? (
            <Button
              disabled={busy}
              onClick={async () => {
                await applyManual("permissions.remove (all sites)");
              }}
              variant="primary"
            >
              Применить
            </Button>
          ) : (
            <Button
              disabled={busy}
              onClick={async () => {
                const decision = requestHostAccess(browser, accessState.allSiteOrigins);
                await applyBroad(selected, decision);
              }}
              variant="primary"
            >
              Применить
            </Button>
          )}
          <Button
            disabled={busy}
            onClick={() => {
              setDraft(undefined);
            }}
            variant="ghost"
          >
            Отмена
          </Button>
        </div>
      )}
    </section>
  );
};
