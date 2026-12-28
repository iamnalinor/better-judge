import { browser } from "@wxt-dev/browser";
import { useId, useState } from "react";

import { Button } from "@better-judge/ui";

import type { AccessMode } from "../domain/access-mode.ts";

import { Brand } from "../brand.tsx";
import { BrowserOperations } from "../permissions/browser-operations.tsx";
import { requestHostAccess } from "../permissions/request-access.ts";
import { ModeCards } from "./mode-cards.tsx";
import { useAccessModeActions, useAccessModeState } from "./use-access-mode.ts";

const PRIVACY_URL = "https://github.com/iamnalinor/better-judge/blob/main/docs/privacy.md";

const MODE_HINT: Record<AccessMode, string> = {
  manual: "Выбор можно поменять в настройках.",
  offer:
    "Браузер спросит про доступ ко всем сайтам. Работать расширение будет только на страницах eJudge.",
  auto: "Браузер спросит про доступ ко всем сайтам. Работать расширение будет только на страницах eJudge.",
};

const DONE_NOTE: Record<AccessMode, string> = {
  manual: "Готово. Открой контест и нажми на значок Better Judge.",
  offer: "Готово. Открой любой контест на eJudge, и появится кнопка.",
  auto: "Готово. Открой любой контест на eJudge.",
};

const DENIED_NOTE =
  "Браузер не выдал доступ ко всем сайтам — сейчас действует режим «Вручную». Можно повторить или поменять выбор в настройках.";

const statusMessage = (
  status:
    | { readonly kind: "denied" }
    | { readonly kind: "done"; readonly mode: AccessMode }
    | { readonly kind: "idle" },
  selected: AccessMode,
): string => {
  if (status.kind === "done") {
    return DONE_NOTE[status.mode];
  }
  return status.kind === "denied" ? DENIED_NOTE : MODE_HINT[selected];
};

const WelcomeHeader = () => (
  <>
    <Brand />
    <h1 className="m-0 mt-6 text-[24px] leading-[30px] font-bold tracking-[-0.01em] text-ink @min-[600px]:mt-8 @min-[600px]:text-[28px] @min-[600px]:leading-[34px]">
      Better Judge установлен
    </h1>
    <p className="m-0 mt-2 max-w-[560px] text-body text-muted">
      Теперь контесты eJudge можно решать в удобном редакторе: условие, код, запуск на тестах и
      отправка на одной странице.
    </p>
  </>
);

const WelcomeFooter = () => (
  <p className="m-0 mt-8 border-t border-rule pt-4 text-footnote text-muted">
    Решения отправляются только на сервер твоего контеста, пароль расширение не хранит.{" "}
    <a
      className="text-ink underline underline-offset-2"
      href={PRIVACY_URL}
      rel="noopener noreferrer"
      target="_blank"
    >
      Политика конфиденциальности
    </a>
  </p>
);

const WelcomeContent = () => {
  const headingId = useId();
  const accessState = useAccessModeState();
  const [choice, setChoice] = useState<AccessMode>();
  const [status, setStatus] = useState<
    | { readonly kind: "denied" }
    | { readonly kind: "done"; readonly mode: AccessMode }
    | { readonly kind: "idle" }
  >({ kind: "idle" });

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
      }
    },
  });

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <main className="@container mx-auto w-full max-w-[784px] px-4 py-6 @min-[600px]:px-8 @min-[600px]:pt-10 @min-[600px]:pb-8">
        <WelcomeHeader />
        <h2
          className="m-0 mt-8 mb-3 text-[20px] leading-[26px] font-semibold text-ink"
          id={headingId}
        >
          Как открывать контесты?
        </h2>
        <ModeCards
          disabled={busy}
          labelledBy={headingId}
          name="welcome-access-mode"
          onChange={(mode) => {
            setChoice(mode);
            setStatus({ kind: "idle" });
          }}
          value={selected}
        />
        <div className="mt-5 flex flex-col items-stretch gap-2.5 @min-[600px]:flex-row @min-[600px]:items-center @min-[600px]:gap-4">
          {selected === "manual" ? (
            <Button
              className="h-[46px] flex-none rounded-lg px-5 text-body"
              disabled={busy}
              onClick={async () => {
                await applyManual("storage.local.set access-mode");
              }}
              variant="primary"
            >
              Продолжить
            </Button>
          ) : (
            <Button
              className="h-[46px] flex-none rounded-lg px-5 text-body"
              disabled={busy}
              onClick={async () => {
                const decision = requestHostAccess(browser, accessState.allSiteOrigins);
                await applyBroad(selected, decision);
              }}
              variant="primary"
            >
              Продолжить
            </Button>
          )}
          <p className="m-0 text-footnote text-muted" role="status">
            {statusMessage(status, selected)}
          </p>
        </div>
        <WelcomeFooter />
      </main>
    </div>
  );
};

export const WelcomeView = () => (
  <BrowserOperations>
    <WelcomeContent />
  </BrowserOperations>
);
