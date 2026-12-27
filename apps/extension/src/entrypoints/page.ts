import { tabMemory } from "../page/tab-memory.ts";
import { browser } from "@wxt-dev/browser";
import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

import { readAutoOpen } from "../domain/auto-open.ts";
import { isRoute } from "../domain/frame-messages.ts";
import { hostPattern } from "../domain/judge-address.ts";
import { originalPageUrl, RETURN_HASH } from "../domain/original-page.ts";
import { hasJudgeMarkup, readJudgePage } from "../page/judge-page.ts";
import { offerApp, openApp } from "../page/judge-tab.ts";
import { APP_TAG, hidePage, showPage } from "../page/replace-page.ts";
import { chooseView, clearRoute, type View } from "../page/view.ts";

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
    return patterns.includes(hostPattern({ origin: location.origin, entryPath: "" }));
  }
  return view === "app";
};

const isReplaced = (): boolean => document.querySelector(APP_TAG) !== null;

/** A page after sign-in opens only where the user has already chosen Better Judge. */
const canOpen = (view: View): boolean =>
  view === "app" ||
  isRoute(location.hash) ||
  document.querySelector('input[type="password"]') !== null;

/** Tells whether Better Judge has taken the page. */
const hasOpened = async (view: View): Promise<boolean> => {
  const isWanted = await isAppWanted(view);
  if (!isWanted && view !== "site") {
    showPage();
  }
  await untilParsed();
  const address = readJudgePage(document, location.href, tabMemory)?.address;
  if (address === undefined) {
    return false;
  }
  if (isWanted && canOpen(view)) {
    openApp(address);
    return true;
  }
  if (!hasJudgeMarkup(document)) {
    // An address of Better Judge where it does not open by itself: eJudge shows only an error there.
    location.replace(originalPageUrl(address));
    return false;
  }
  await offerApp(address);
  return false;
};

const run = async (): Promise<void> => {
  const chosen = chooseView({ history, href: location.href, memory: tabMemory });
  // In a tab that was open before the extension could reach it, the user may be busy already.
  const view = document.readyState === "loading" ? chosen : "site";
  if (location.hash === RETURN_HASH) {
    clearRoute(history, location);
  }
  if (view === "site") {
    await hasOpened(view);
    return;
  }
  // Before the first paint: the original page must not flash.
  hidePage();
  let isTaken = false;
  try {
    isTaken = await hasOpened(view);
  } finally {
    if (!isTaken) {
      showPage();
    }
  }
};

/** Runs at the start of every page of the allowed hosts, and once in the tabs already open. */
// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineUnlistedScript(() => {
  if (!isReplaced()) {
    void run();
  }
});
