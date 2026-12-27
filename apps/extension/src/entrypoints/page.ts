import { browser } from "@wxt-dev/browser";
import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

import { isInsecureUrl } from "@better-judge/transport-ext";

import { publicRoute } from "../domain/app-route.ts";
import { readAutoOpen } from "../domain/auto-open.ts";
import { hostPattern, type JudgeAddress } from "../domain/judge-address.ts";
import { sitePageUrl } from "../domain/original-page.ts";
import { isReplaced } from "../page/document-state.ts";
import { hasJudgeMarkup, readAppPage, readJudgePage } from "../page/judge-page.ts";
import {
  beginOpening,
  createReturnUrl,
  handleTabMessage,
  offerApp,
  replaceWithApp,
  watchBanner,
} from "../page/judge-tab.ts";
import { APP_TAG, type PageCover, uncoverPage } from "../page/page-cover.ts";
import { tabMemory } from "../page/tab-memory.ts";
import { chooseView, clearReturnMark, noteSiteVisit, type View } from "../page/view.ts";
import { reportStartupError } from "../startup-error.ts";

const untilParsed = async (): Promise<void> => {
  if (document.readyState === "loading") {
    await new Promise((resolve) => {
      document.addEventListener("DOMContentLoaded", resolve, { once: true });
    });
  }
};

// A late injection installs the listener for the popup. It must not navigate away from its target.
type InitialView = "existing" | View;

const isAppWanted = async (view: InitialView): Promise<boolean> => {
  if (view === "sign-in") {
    const patterns = await readAutoOpen(browser);
    return patterns.includes(hostPattern(location));
  }
  return view === "app";
};

/** A page after sign-in opens only where the user has already chosen Better Judge. */
const canOpen = (view: InitialView): boolean =>
  view === "app" ||
  publicRoute(location.hash) !== undefined ||
  document.querySelector('input[type="password"]') !== null;

const initialView = (wasReplaced: boolean): InitialView =>
  wasReplaced || document.readyState === "loading"
    ? chooseView({ history, href: location.href, memory: tabMemory })
    : "existing";

const showSite = async (address: JudgeAddress, view: InitialView): Promise<void> => {
  if (!hasJudgeMarkup(document)) {
    if (view !== "existing") {
      location.replace(sitePageUrl(address));
    }
    return;
  }
  noteSiteVisit(new URL(location.href), tabMemory);
  await offerApp(address);
};

const addressFor = (view: InitialView) =>
  (view === "app" ? readAppPage : readJudgePage)(document, location.href, tabMemory)?.address;

const show = async (
  view: InitialView,
  cover: PageCover | undefined,
  isWanted: boolean,
): Promise<void> => {
  if (isWanted && cover?.signal.aborted === true) {
    return;
  }
  const address = addressFor(view);
  if (address === undefined) {
    clearReturnMark(new URL(location.href));
    return;
  }
  if (isWanted && cover !== undefined && canOpen(view)) {
    cover.signal.removeEventListener("abort", recoverBeforeMount);
    replaceWithApp(address, cover);
    return;
  }
  cover?.restore();
  await showSite(address, view);
};

const recoverBeforeMount = (): void => {
  const address = addressFor("app");
  if (address === undefined) {
    return;
  }
  const url = createReturnUrl(address)(false);
  if (url !== undefined) {
    location.replace(url);
  }
};

const startCover = (view: InitialView): PageCover | undefined => {
  if (view === "site" || view === "existing") {
    return undefined;
  }
  const cover = beginOpening();
  if (view === "app") {
    cover.signal.addEventListener("abort", recoverBeforeMount, { once: true });
  }
  return cover;
};

const run = async (view: InitialView): Promise<void> => {
  const cover = startCover(view);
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
    void reportStartupError("page.js", error);
  } finally {
    if (!isReplaced()) {
      cover?.restore();
    }
  }
};

const start = (): void => {
  const wasReplaced = document.querySelector(APP_TAG) !== null;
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
