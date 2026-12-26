import { browser } from "@wxt-dev/browser";
import { useEffect, useState } from "react";

import { BrandMark, BrandWordmark, Button, ErrorPanel, Sliders, Spinner } from "@better-judge/ui";

import type { PopupPage } from "./active-contest.ts";
import {isInsecureUrl,safeDiagnostic} from "@better-judge/transport-ext";
import { backgroundReply } from "../background-reply.ts";
import {HttpsRequired} from "../permissions/https-required.tsx";

import { findActivePage } from "./active-contest.ts";
import { ContestFound } from "./contest-found.tsx";
import { JuryPage, LoadingPage, SystemPage, UnknownPage } from "./no-contest.tsx";
import { openSettings } from "./open-pages.ts";

/** Usually lasts for a blink, so it fades in late. A page that is still loading takes longer. */
const Searching = () => (
  <p
    className="m-0 flex flex-1 animate-[bj-fade-in_200ms_250ms_both] items-center justify-center gap-2 text-footnote text-muted"
    role="status"
  >
    <Spinner size={16} />
    Проверяю страницу
  </p>
);

const PageScreen = ({ page }: { readonly page: PopupPage }) => {
  switch (page.kind) {
    case "contest": {
      return isInsecureUrl(new URL(page.address.instance.origin)) ? <HttpsRequired address={page.address} originalPath={page.originalPath}/> : <ContestFound page={page} />;
    }
    case "jury": {
      return <JuryPage url={page.url} />;
    }
    case "loading": {
      return <LoadingPage />;
    }
    case "system": {
      return <SystemPage />;
    }
    case "unknown": {
      return <UnknownPage />;
    }
  }
};

export const PopupView = () => {
  const [page, setPage] = useState<PopupPage>();
 const [backgroundFailure,setBackgroundFailure]=useState<string>();
 const [failure,setFailure]=useState<string>();
  useEffect(() => {
    const search = async (): Promise<void> => {
      try {setPage(await findActivePage(browser));}catch(error){setFailure(safeDiagnostic(error));}
    };
    const readFailure = async (): Promise<void> => {
      try {
        backgroundReply(await browser.runtime.sendMessage("take-background-error"));
      } catch (error) {
        setBackgroundFailure(safeDiagnostic(error));
      }
    };
    void readFailure();

    void search();
  }, []);
  return (
    <main className="flex min-h-44 w-80 flex-col gap-4 bg-paper p-4 text-ink">
      <header className="-mt-1 -mr-2 flex items-center justify-between">
        <span className="flex items-center gap-2 text-[16px] leading-none font-bold tracking-[-0.01em]">
          <BrandMark />
          <span>
            <BrandWordmark />
          </span>
        </span>
        <Button
          aria-label="Настройки"
          onClick={openSettings}
          size="icon"
          title="Настройки"
          variant="ghost"
        >
          <Sliders size={18} />
        </Button>
      </header>
      {backgroundFailure!==undefined && <ErrorPanel compact summary={backgroundFailure} title="Ошибка расширения"/>}
 {failure!==undefined ? <ErrorPanel compact summary={failure} title="Не удалось проверить страницу"/> : page === undefined ? <Searching /> : <PageScreen page={page} />}
    </main>
  );
};
