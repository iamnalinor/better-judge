import { browser } from "@wxt-dev/browser";
import { useEffect, useState } from "react";

import { BrandMark, BrandWordmark, Button, Sliders, Spinner } from "@better-judge/ui";

import type { ActivePage } from "../domain/page-report.ts";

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

const PageScreen = ({ page }: { readonly page: ActivePage }) => {
  switch (page.kind) {
    case "contest": {
      return <ContestFound page={page} />;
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
  const [page, setPage] = useState<ActivePage>();
  useEffect(() => {
    const search = async (): Promise<void> => {
      setPage(await findActivePage(browser));
    };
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
      {page === undefined ? <Searching /> : <PageScreen page={page} />}
    </main>
  );
};
