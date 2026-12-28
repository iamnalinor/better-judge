import { browser } from "@wxt-dev/browser";

import { diagnostic, reportFailure } from "./domain/diagnostic.ts";

/** The judge can observe window messages. Keep the reason on the extension's private channel. */
export const reportStartupError = async (operation: string, error: unknown): Promise<void> => {
  try {
    await browser.runtime.sendMessage({
      type: "startup-error",
      error: diagnostic(operation, error),
    });
  } catch {
    reportFailure(operation, error);
  }
};
