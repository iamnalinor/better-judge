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
  offerAfterTimeout,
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

const showSite = async (
  address: JudgeAddress,
  view: InitialView,
  shouldRecover = false,
): Promise<void> => {
  if (hasJudgeMarkup(document)) {
    noteSiteVisit(new URL(location.href), tabMemory);
    await offerApp(address);
    return;
  }
  if (view === "existing") {
    return;
  }
  const url = shouldRecover ? createReturnUrl(address)(false) : sitePageUrl(address);
  if (url !== undefined) {
    location.replace(url);
  }
};

const addressFor = (view: InitialView) =>
  (view === "app" ? readAppPage : readJudgePage)(document, location.href, tabMemory)?.address;

type ShowOptions = {
  readonly cover: PageCover | undefined;
  readonly isWanted: boolean;
  readonly onAbort: (() => void) | undefined;
};

const resolveAddress = (view: InitialView) =>
  addressFor(view) ?? (publicRoute(location.hash) === undefined ? undefined : addressFor("app"));

const detachAbort = (cover: PageCover | undefined, onAbort: (() => void) | undefined): void => {
  if (onAbort !== undefined) {
    cover?.signal.removeEventListener("abort", onAbort);
  }
};

const show = async (
  view: InitialView,
  { cover, isWanted, onAbort }: ShowOptions,
): Promise<void> => {
  const isTimedOut = isWanted && cover?.signal.aborted === true;
  if (isTimedOut && hasJudgeMarkup(document)) {
    await offerAfterTimeout(cover);
    return;
  }
  const address = resolveAddress(view);
  if (address === undefined) {
    clearReturnMark(new URL(location.href));
    return;
  }
  if (isWanted && !isTimedOut && cover !== undefined && canOpen(view)) {
    detachAbort(cover, onAbort);
    replaceWithApp(address, cover);
    return;
  }
  cover?.restore();
  await showSite(address, view, isTimedOut);
};

const recoverBeforeMount = (view: InitialView): void => {
  if (view !== "app" && publicRoute(location.hash) === undefined) {
    return;
  }
  const address = addressFor("app");
  if (address === undefined) {
    return;
  }
  const url = createReturnUrl(address)(false);
  if (url !== undefined) {
    location.replace(url);
  }
};

const startCover = (
  view: InitialView,
): { readonly cover?: PageCover; readonly onAbort?: () => void } => {
  if (view === "site" || view === "existing") {
    return {};
  }
  const cover = beginOpening();
  const onAbort = () => {
    recoverBeforeMount(view);
  };
  cover.signal.addEventListener("abort", onAbort, { once: true });
  return { cover, onAbort };
};

const shouldWantApp = async (view: InitialView): Promise<boolean> => {
  try {
    return await isAppWanted(view);
  } catch (error) {
    void reportStartupError("page.js", error);
    return false;
  }
};

const cancelCover = (cover: PageCover | undefined, onAbort: (() => void) | undefined): void => {
  if (onAbort !== undefined) {
    cover?.signal.removeEventListener("abort", onAbort);
  }
  cover?.restore();
};

const run = async (view: InitialView): Promise<void> => {
  const { cover, onAbort } = startCover(view);
  try {
    const isWanted = await shouldWantApp(view);
    if (!isWanted) {
      cancelCover(cover, onAbort);
    }
    await untilParsed();
    if (!isReplaced()) {
      await show(view, { cover, isWanted, onAbort });
    }
  } catch (error) {
    void reportStartupError("page.js", error);
  } finally {
    if (!isReplaced()) {
      cancelCover(cover, onAbort);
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
