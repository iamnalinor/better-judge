import { browser } from "@wxt-dev/browser";
import { defineBackground } from "wxt/utils/define-background";

import { installContestIcon } from "../background/contest-icon.ts";
import { startBackground } from "../background/start-background.ts";

/** Only a static label: an error of the browser API can contain a page address. */
const report = (): void => {
  // eslint-disable-next-line no-console -- The console of the background page is the only place to report its failures.
  console.error("Better Judge: background task failed");
};

const markContests = async (): Promise<void> => {
  try {
    await installContestIcon(browser);
  } catch {
    report();
  }
};

// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineBackground(() => {
  startBackground(browser, report);
  if (import.meta.env.CHROME) {
    browser.runtime.onInstalled.addListener(() => {
      void markContests();
    });
  }
});
