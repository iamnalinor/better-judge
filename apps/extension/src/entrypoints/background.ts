import { browser } from "@wxt-dev/browser";
import { defineBackground } from "wxt/utils/define-background";

import { installContestIcon } from "../background/contest-icon.ts";
import { startBackground } from "../background/start-background.ts";

// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineBackground(() => {
  const report = startBackground(browser);
  if (import.meta.env.CHROME) {
    const markContests = async (): Promise<void> => {
      try {
        await installContestIcon(browser);
      } catch (error) {
        report(error);
      }
    };
    browser.runtime.onInstalled.addListener(() => {
      void markContests();
    });
  }
});
