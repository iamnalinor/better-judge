import { browser } from "@wxt-dev/browser";
import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

import { isInsecureUrl } from "@better-judge/transport-ext";

import { readAutoOpen } from "../domain/auto-open.ts";
import { reportFailure } from "../domain/diagnostic.ts";
import { isRoute } from "../domain/frame-messages.ts";
import { hostPattern, type JudgeAddress } from "../domain/judge-address.ts";
import { originalPageUrl } from "../domain/original-page.ts";
import { hasJudgeMarkup, readJudgePage } from "../page/judge-page.ts";
import {
  beginOpening,
  handleTabMessage,
  isReplaced,
  offerApp,
  replaceWithApp,
  watchBanner,
} from "../page/judge-tab.ts";
import { type PageCover, uncoverPage } from "../page/page-cover.ts";
import { tabMemory } from "../page/tab-memory.ts";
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
  wasReplaced || document.readyState === "loading"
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

const show = async (view: View, cover: PageCover | undefined, isWanted: boolean): Promise<void> => {
  if (isWanted && cover?.signal.aborted === true) {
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
};

const run = async (view: View): Promise<void> => {
  const cover = view === "site" ? undefined : beginOpening();
  try {
    const isWanted = await isAppWanted(view);
    if (!isWanted) {
      cover?.restore();
    }
    await untilParsed();
    if (!isReplaced()) {
      await show(view, cover, isWanted);
    }
  } catch (error) {
    reportFailure("page.js", error);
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
  void run(initialView(wasReplaced));
};

/** Repeated injections share the isolated world. A reloaded extension gets a fresh one. */
// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineUnlistedScript(() => {
  if ("betterJudgePage" in globalThis || isInsecureUrl(new URL(location.href))) {
    return;
  }
  Object.assign(globalThis, { betterJudgePage: true });
  if (document.firstElementChild !== null) {
    start();
    return;
  }
  const observer = new MutationObserver(() => {
    if (document.firstElementChild === null) {
      return;
    }

    observer.disconnect();
    start();
  });
  observer.observe(document, { childList: true });
});
