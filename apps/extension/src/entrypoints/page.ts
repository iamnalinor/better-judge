import { tabMemory } from "../page/tab-memory.ts";
import { browser } from "@wxt-dev/browser";
import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

import { reportFailure } from "../domain/diagnostic.ts";
import { readAutoOpen } from "../domain/auto-open.ts";
import { isRoute } from "../domain/frame-messages.ts";
import { hostPattern, type JudgeAddress } from "../domain/judge-address.ts";
import { originalPageUrl } from "../domain/original-page.ts";
import { hasJudgeMarkup, readJudgePage } from "../page/judge-page.ts";
import {
  beginOpening,
  handleTabMessage,
  isReplaced,
  offerApp,
  watchBanner,
  replaceWithApp,
} from "../page/judge-tab.ts";
import { uncoverPage } from "../page/page-cover.ts";
import { chooseView, noteSiteVisit, type View } from "../page/view.ts";

const untilParsed = async (): Promise<void> => {
  if (document.readyState === "loading") {
    await new Promise((resolve) => {
      document.addEventListener("DOMContentLoaded", resolve, { once: true });
    });
  }
};

const isAppWanted = async (view: View): Promise<boolean> => {
  if (view === "sign-in") {
    const patterns = await readAutoOpen(browser);
    return patterns.includes(hostPattern(location));
  }
  return view === "app";
};

/** A page after sign-in opens only where the user has already chosen Better Judge. */
const canOpen = (view: View): boolean =>
  view === "app" ||
  isRoute(location.hash) ||
  document.querySelector('input[type="password"]') !== null;

const initialView = (wasReplaced: boolean): View =>
  document.readyState === "loading" || wasReplaced
    ? chooseView({ history, href: location.href, memory: tabMemory })
    : "site";

const showSite = async (address: JudgeAddress, isWanted: boolean): Promise<void> => {
  if (!hasJudgeMarkup(document)) {
    if (!isWanted) {
      location.replace(originalPageUrl(address));
    }
    return;
  }
  noteSiteVisit(new URL(location.href), tabMemory);
  await offerApp(address);
};

const run = async (view: View): Promise<void> => {
  const cover = view === "site" ? undefined : beginOpening();
  try {
    const isWanted = await isAppWanted(view);
    if (!isWanted) {
      cover?.restore();
    }
    await untilParsed();
    if (isReplaced() || (isWanted && cover?.signal.aborted === true)) {
      return;
    }
    const address = readJudgePage(document, location.href, tabMemory)?.address;
    if (address === undefined) {
      return;
    }
    if (isWanted && cover !== undefined && canOpen(view)) {
      replaceWithApp(address, cover);
      return;
    }
    cover?.restore();
    await showSite(address, isWanted);
  } finally {
    if (!isReplaced()) {
      cover?.restore();
    }
  }
};

const start = (): void => {
  const wasReplaced = isReplaced();
  uncoverPage();
  browser.runtime.onMessage.addListener(handleTabMessage);
  watchBanner();
  void run(initialView(wasReplaced)).catch((error: unknown) => {
    reportFailure("page.js", error);
  });
};

/** Repeated injections share the isolated world. A reloaded extension gets a fresh one. */
// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineUnlistedScript(() => {
  if ("betterJudgePage" in globalThis) {
    return;
  }
  Object.assign(globalThis, { betterJudgePage: true });
  if (document.documentElement !== null) {
    start();
    return;
  }
  const observer = new MutationObserver(() => {
    if (document.documentElement !== null) {
      observer.disconnect();
      start();
    }
  });
  observer.observe(document, { childList: true });
});
