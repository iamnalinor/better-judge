import { browser } from "@wxt-dev/browser";
import { defineBackground } from "wxt/utils/define-background";

import { installContestIcon } from "../background/contest-icon.ts";
import { offerAccess } from "../background/offer-access.ts";
import { startBackground } from "../background/start-background.ts";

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
  // Does nothing in a browser without such requests.
  offerAccess(browser);
  if (import.meta.env.CHROME) {
    browser.runtime.onInstalled.addListener(() => {
      void markContests(report);
    });
  }
});
