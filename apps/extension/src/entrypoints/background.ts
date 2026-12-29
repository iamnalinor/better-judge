import { browser } from "@wxt-dev/browser";
import { defineBackground } from "wxt/utils/define-background";

import { isLocale } from "@better-judge/app-shell";

import { installContestIcon } from "../background/contest-icon.ts";
import { offerAccess } from "../background/offer-access.ts";
import { notifyLanguage } from "../background/open-tabs.ts";
import { startBackground } from "../background/start-background.ts";
import { initializeLocale, LANGUAGE_KEY } from "../domain/locale.ts";

const markContests = async (report: (error: unknown) => void): Promise<void> => {
  try {
    await installContestIcon(browser);
  } catch (error) {
    report(error);
  }
};

// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineBackground(() => {
  const report = startBackground(browser);
  const run = async (operation: Promise<void>) => {
    try {
      await operation;
    } catch (error) {
      report(error);
    }
  };
  void run(initializeLocale(browser));
  browser.storage.local.onChanged.addListener((changes) => {
    const change = changes[LANGUAGE_KEY];
    if (isLocale(change?.newValue) && change.newValue !== change.oldValue) {
      void run(notifyLanguage(browser, change.newValue));
    }
  });
  // Does nothing in a browser without such requests.
  offerAccess(browser);
  if (import.meta.env.CHROME) {
    browser.runtime.onInstalled.addListener(() => {
      void markContests(report);
    });
  }
});
