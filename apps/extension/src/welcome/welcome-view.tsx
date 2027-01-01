import { browser } from "@wxt-dev/browser";
import { useEffect, useId, useState } from "react";

import { LanguageSwitcher } from "@better-judge/app-shell";
import { Button } from "@better-judge/ui";

import type { AccessMode } from "../domain/access-mode.ts";
import type { AccessModeState } from "../settings/use-sites.ts";

import { Brand } from "../brand.tsx";
import { type AppMessages, useAppMessages } from "../messages.ts";
import { PageFooter } from "../page-footer.tsx";
import { BrowserOperations } from "../permissions/browser-operations.tsx";
import { requestHostAccess } from "../permissions/request-access.ts";
import { DoneView } from "./done-view.tsx";
import { ModeCards } from "./mode-cards.tsx";
import { useAccessModeActions, useAccessModeState } from "./use-access-mode.ts";

const modeHint = (m: AppMessages): Record<AccessMode, string> => ({
  manual: m.changeLater,
  offer: m.permissionExplanation,
  auto: m.permissionExplanation,
});

const WelcomeHeader = () => {
  const m = useAppMessages();
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <Brand />
        <LanguageSwitcher />
      </div>
      <h1 className="m-0 mt-6 text-[24px] leading-[30px] font-bold tracking-[-0.01em] text-ink @min-[600px]:mt-8 @min-[600px]:text-[28px] @min-[600px]:leading-[34px]">
        {m.installed}
      </h1>
      <p className="m-0 mt-2.5 max-w-[640px] text-body text-pretty text-muted">{m.welcome}</p>
    </>
  );
};

const ContinueButton = ({
  accessState,
  actions: { applyBroad, applyManual, busy },
  selected,
}: {
  readonly accessState: AccessModeState;
  readonly actions: ReturnType<typeof useAccessModeActions>;
  readonly selected: AccessMode;
}) => {
  const m = useAppMessages();
  const isDisabled = busy || !accessState.isLoaded;
  return selected === "manual" ? (
    <Button
      className="h-[46px] flex-none rounded-lg px-5 text-body"
      disabled={isDisabled}
      onClick={async () => {
        await applyManual("storage.local.set access-mode");
      }}
      variant="primary"
    >
      {m.continue}
    </Button>
  ) : (
    <Button
      className="h-[46px] flex-none rounded-lg px-5 text-body"
      disabled={isDisabled}
      onClick={async () => {
        const decision = requestHostAccess(browser, accessState.allSiteOrigins);
        await applyBroad(selected, decision);
      }}
      variant="primary"
    >
      {m.continue}
    </Button>
  );
};

type WelcomeStatus =
  | { readonly kind: "denied" }
  | { readonly kind: "done"; readonly mode: AccessMode }
  | { readonly kind: "idle" }
  | { readonly kind: "remove-failed" };

const welcomeStatusText = (m: AppMessages, status: WelcomeStatus, selected: AccessMode): string => {
  if (status.kind === "denied") {
    return m.permissionDenied;
  }
  if (status.kind === "remove-failed") {
    return m.revokeFailed;
  }
  return modeHint(m)[selected];
};

const WelcomeContent = () => {
  const m = useAppMessages();
  useEffect(() => {
    document.title = m.installed;
  }, [m]);
  const headingId = useId();
  const accessState = useAccessModeState();
  const [choice, setChoice] = useState<AccessMode>();
  const [status, setStatus] = useState<WelcomeStatus>({ kind: "idle" });

  const selected: AccessMode =
    choice ?? (accessState.hasStoredChoice ? accessState.effectiveMode : "offer");

  const { applyBroad, applyManual, busy } = useAccessModeActions(accessState, {
    shouldResetOnDeny: true,
    onOutcome: (outcome) => {
      if (outcome.kind === "granted") {
        setStatus({ kind: "done", mode: outcome.mode });
      } else if (outcome.kind === "denied") {
        setStatus({ kind: "denied" });
      } else if (outcome.isRemoved) {
        setStatus({ kind: "done", mode: "manual" });
      } else {
        setStatus({ kind: "remove-failed" });
      }
    },
  });

  if (status.kind === "done") {
    return (
      <DoneView
        mode={status.mode}
        onBack={() => {
          setStatus({ kind: "idle" });
        }}
      />
    );
  }

  const statusText = welcomeStatusText(m, status, selected);

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <main className="@container mx-auto w-full max-w-[960px] px-5 py-8 min-[600px]:px-8 min-[600px]:pt-12 min-[600px]:pb-10">
        <WelcomeHeader />
        <h2
          className="m-0 mt-10 mb-4 text-[20px] leading-[26px] font-semibold text-ink"
          id={headingId}
        >
          {m.howOpen}
        </h2>
        <ModeCards
          disabled={busy || !accessState.isLoaded}
          labelledBy={headingId}
          name="welcome-access-mode"
          onChange={(mode) => {
            setChoice(mode);
            setStatus({ kind: "idle" });
          }}
          value={selected}
        />
        <div className="mt-6 flex flex-col items-stretch gap-3 @min-[600px]:flex-row @min-[600px]:items-center @min-[600px]:gap-5">
          <ContinueButton
            accessState={accessState}
            actions={{ applyBroad, applyManual, busy }}
            selected={selected}
          />
          <p className="m-0 max-w-[600px] text-footnote text-pretty text-muted" role="status">
            {statusText}
          </p>
        </div>
        <PageFooter />
      </main>
    </div>
  );
};

export const WelcomeView = () => (
  <BrowserOperations>
    <WelcomeContent />
  </BrowserOperations>
);
