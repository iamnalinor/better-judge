import { browser } from "@wxt-dev/browser";
import { defineBackground } from "wxt/utils/define-background";

import { installContestIcon } from "../background/contest-icon.ts";
import { offerAccess } from "../background/offer-access.ts";
import { startBackground } from "../background/start-background.ts";
import { initializeLocale } from "../domain/locale.ts";

const runTask = async (task: Promise<void>, report: (error: unknown) => void): Promise<void> => {
  try {
    await task;
  } catch (error) {
    report(error);
  }
};

// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineBackground(() => {
  const report = startBackground(browser);
  void runTask(initializeLocale(browser), report);
  // Does nothing in a browser without such requests.
  offerAccess(browser);
  if (import.meta.env.CHROME) {
    browser.runtime.onInstalled.addListener(() => {
      void runTask(installContestIcon(browser), report);
    });
  }
});
