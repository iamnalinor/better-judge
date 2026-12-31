import { browser } from "@wxt-dev/browser";
import { useEffect, useState } from "react";

import { LanguageSwitcher } from "@better-judge/app-shell";
import { isInsecureUrl, safeDiagnostic } from "@better-judge/transport-ext";
import { Button, ErrorPanel, localizeDiagnostic, Sliders, useMessages } from "@better-judge/ui";

import { backgroundReply } from "../background-reply.ts";
import { Brand } from "../brand.tsx";
import { useAppMessages } from "../messages.ts";
import { BrowserOperations, useBrowserOperation } from "../permissions/browser-operations.tsx";
import { HttpsRequired } from "../permissions/https-required.tsx";
import { findActivePage, type PopupPage } from "./active-contest.ts";
import { CheckFailure, Checking } from "./checking.tsx";
import { ContestFound } from "./contest-found.tsx";
import { JuryPage, LoadingPage, SystemPage, UnknownPage } from "./no-contest.tsx";
import { openSettings } from "./open-pages.ts";

const PageScreen = ({ page, retry }: { readonly page: PopupPage; readonly retry: () => void }) => {
  switch (page.kind) {
    case "contest": {
      return isInsecureUrl(new URL(page.address.instance.origin)) ? (
        <HttpsRequired address={page.address} originalPath={page.originalPath} />
      ) : (
        <ContestFound page={page} retry={retry} />
      );
    }
    case "jury": {
      return <JuryPage address={page.address} url={page.url} />;
    }
    case "loading": {
      return <LoadingPage />;
    }
    case "system": {
      return <SystemPage />;
    }
    case "unknown": {
      return <UnknownPage initialAddress={page.url ?? ""} />;
    }
    default: {
      const exhaustive: never = page;
      return exhaustive;
    }
  }
};

const Search = ({ retry }: { readonly retry: () => void }) => {
  const m = useAppMessages();
  const [page, setPage] = useState<PopupPage | string>();
  useEffect(() => {
    const controller = new AbortController();
    const search = async (): Promise<void> => {
      try {
        setPage(await findActivePage(browser, controller.signal));
      } catch (error) {
        if (!controller.signal.aborted) {
          setPage(safeDiagnostic(error));
        }
      }
    };
    void search();
    return () => {
      controller.abort();
    };
  }, []);
  if (page === undefined) {
    return <Checking />;
  }
  if (typeof page === "string") {
    return <CheckFailure reason={page} retry={retry} title={m.pageCheckFailed} />;
  }
  return <PageScreen page={page} retry={retry} />;
};

const Popup = () => {
  const m = useAppMessages();
  const ui = useMessages();
  const run = useBrowserOperation();
  const [attempt, setAttempt] = useState(0);
  const [backgroundFailure, setBackgroundFailure] = useState<string>();
  useEffect(() => {
    const readFailure = async (): Promise<void> => {
      try {
        backgroundReply(await browser.runtime.sendMessage("take-background-error"));
      } catch (error) {
        // The background has already named the operation that failed.
        setBackgroundFailure(safeDiagnostic(error).replace(/^Error: /u, ""));
      }
    };
    void readFailure();
  }, []);
  return (
    <main className="flex min-h-48 w-80 flex-col gap-4 bg-paper p-4 text-ink">
      <header className="-mt-1 -mr-2 flex items-center justify-between">
        <Brand small />
        <div className="flex shrink-0 items-center gap-2">
          <LanguageSwitcher />
          <Button
            aria-label={m.settings}
            onClick={async () => {
              await run("runtime.openOptionsPage", openSettings());
            }}
            size="icon"
            title={m.settings}
            variant="ghost"
          >
            <Sliders size={18} />
          </Button>
        </div>
      </header>
      {backgroundFailure !== undefined && (
        <ErrorPanel
          compact
          summary={localizeDiagnostic(backgroundFailure, ui)}
          title={m.extensionError}
        />
      )}
      <div className="flex flex-1 flex-col gap-4" ref={focusPrimary}>
        <Search
          key={attempt}
          retry={() => {
            setAttempt(attempt + 1);
          }}
        />
      </div>
    </main>
  );
};

/** Wait for the permission check without taking focus away from the settings button. */
const focusPrimary = (element: HTMLDivElement | null) => {
  if (element === null) {
    return;
  }
  const focus = () => {
    if (document.activeElement !== document.body) {
      return;
    }
    const primary = element.querySelector<HTMLElement>("[data-primary]");
    (primary ?? element.querySelector<HTMLElement>("input,button:not(:disabled),a"))?.focus();
  };
  const observer = new MutationObserver(focus);
  observer.observe(element, { childList: true, subtree: true });
  focus();
  return () => {
    observer.disconnect();
  };
};

export const PopupView = () => (
  <BrowserOperations>
    <Popup />
  </BrowserOperations>
);
