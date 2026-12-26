import { browser } from "@wxt-dev/browser";
import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

import { readAutoOpen } from "../domain/auto-open.ts";
import { hostPattern } from "../domain/judge-address.ts";
import { RETURN_HASH } from "../domain/original-page.ts";
import { readJudgePage } from "../page/judge-page.ts";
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

/** Tells whether Better Judge has taken the page. */
const hasOpened = async (view: View): Promise<boolean> => {
  const isWanted = await isAppWanted(view);
  if (!isWanted && view !== "site") {
    showPage();
  }
  await untilParsed();
  const address = readJudgePage(document, location.href, sessionStorage);
  if (address === undefined) {
    return false;
  }
  if (isWanted && (view === "app" || document.querySelector('input[type="password"]') !== null)) {
    openApp(address);
    return true;
  }
  await offerApp(address);
  return false;
};

const run = async (): Promise<void> => {
  const chosen = chooseView({ history, href: location.href, memory: sessionStorage });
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
