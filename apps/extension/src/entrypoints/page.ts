import { browser } from "@wxt-dev/browser";
import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

import { isInsecureUrl } from "@better-judge/transport-ext";

import { publicRoute } from "../domain/app-route.ts";
import { isParticipantPath, type JudgeAddress } from "../domain/judge-address.ts";
import { sitePageUrl } from "../domain/original-page.ts";
import { isReplaced } from "../page/document-state.ts";
import { hasJudgeMarkup, readAppPage, readJudgePage } from "../page/judge-page.ts";
import {
  beginOpening,
  handleTabMessage,
  offerAfterTimeout,
  offerApp,
  replaceWithApp,
  watchBanner,
} from "../page/judge-tab.ts";
import { APP_TAG, type PageCover, uncoverPage } from "../page/page-cover.ts";
import { readPageSettings } from "../page/page-settings.ts";
import { createReturnUrl } from "../page/tab-address.ts";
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

const isAppWanted = async (view: InitialView): Promise<boolean | undefined> => {
  const settings = view === "sign-in" ? await readPageSettings() : undefined;
  return view === "sign-in" ? settings?.isAutoOpen : view === "app";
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
  readonly isTimedOut: boolean;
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
  { cover, isTimedOut, isWanted, onAbort }: ShowOptions,
): Promise<void> => {
  if (isTimedOut && cover !== undefined && hasJudgeMarkup(document)) {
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

const waitUntilAborted = (signal: AbortSignal): Promise<"aborted"> =>
  signal.aborted
    ? Promise.resolve("aborted")
    : new Promise((resolve) => {
        signal.addEventListener(
          "abort",
          () => {
            resolve("aborted");
          },
          { once: true },
        );
      });

const readWanted = async (
  view: InitialView,
  cover: PageCover | undefined,
): Promise<"aborted" | boolean> => {
  const isWanted = async (): Promise<boolean> => (await isAppWanted(view)) === true;
  return cover === undefined
    ? await isWanted()
    : await Promise.race([isWanted(), waitUntilAborted(cover.signal)]);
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

const cancelCover = (cover: PageCover | undefined, onAbort: (() => void) | undefined): void => {
  if (onAbort !== undefined) {
    cover?.signal.removeEventListener("abort", onAbort);
  }
  cover?.restore();
};

const run = async (view: InitialView): Promise<void> => {
  const { cover, onAbort } = startCover(view);
  const parsed = untilParsed();
  try {
    const wanted = await readWanted(view, cover);
    if (wanted === false) {
      cancelCover(cover, onAbort);
    }
    await parsed;
    if (!isReplaced()) {
      const isWanted = wanted === true;
      const isTimedOut = wanted === "aborted" || (isWanted && cover?.signal.aborted === true);
      await show(view, { cover, isTimedOut, isWanted, onAbort });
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
  if (location.pathname === "/" && location.search === "") {
    clearReturnMark(new URL(location.href));
    return;
  }
  if (
    !isParticipantPath(location.pathname) ||
    "betterJudgePage" in globalThis ||
    isInsecureUrl(new URL(location.href))
  ) {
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
