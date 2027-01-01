import { browser } from "@wxt-dev/browser";

import type { TabTarget } from "../domain/page-report.ts";
import type { AppMessages } from "../messages.ts";
import type { AccessDecision } from "../permissions/request-access.ts";

import { askBackground, hasConfirmed } from "../domain/ask-background.ts";
import { diagnostic } from "../domain/diagnostic.ts";
import { saveIntent } from "../storage/connection-intent.ts";
import { sendTabCommand } from "../tab-command.ts";

export const askToReplaceTab = async (target: TabTarget): Promise<void> => {
  await sendTabCommand(browser, target, { type: "replace" });
  window.close();
};

export const returnToSite = async (m: AppMessages, target: TabTarget): Promise<void> => {
  const { tabId, writer } = target;
  const isSaved = await hasConfirmed({
    type: "flush-app",
    tabId,
    ...(writer !== undefined && { writer }),
  });
  if (!isSaved && !globalThis.confirm(m.leave)) {
    return;
  }
  await sendTabCommand(browser, target, { type: "return-to-site" });
  window.close();
};

export const openPage = async (url: string): Promise<void> => {
  await browser.tabs.create({ url });
  window.close();
};

export const openSettings = async (): Promise<void> => {
  await browser.runtime.openOptionsPage();
  window.close();
};

/** Start the write in the same click. The background observes both the write and the grant. */
export const finishConnection = async (
  intent: TabTarget,
  decision: Promise<AccessDecision>,
): Promise<AccessDecision> => {
  const saved = saveIntent(browser, intent);
  const [result, stored] = await Promise.allSettled([decision, saved] as const);
  if (stored.status === "rejected") {
    throw new Error(diagnostic("storage.session.set", stored.reason));
  }
  const requestId = stored.value;
  if (result.status === "rejected" || result.value !== "granted") {
    await browser.storage.session.remove(requestId);
    if (result.status === "rejected") {
      throw new Error(diagnostic("permissions.request", result.reason));
    }
    return result.value;
  }
  await askBackground({ type: "finish-connection", requestId });
  window.close();
  return result.value;
};
