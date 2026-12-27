import { browser } from "@wxt-dev/browser";

import type { AccessDecision } from "../permissions/request-access.ts";

import { diagnostic } from "../domain/diagnostic.ts";
import { appSearch } from "../domain/app-address.ts";
import { RETURN_MESSAGE } from "../domain/messages.ts";
import { askBackground } from "../domain/ask-background.ts";
import { type Intent, saveIntent } from "../storage/connection-intent.ts";

/** Request the very document inspected by the popup. */
export const askToReplaceTab = async ({ tabId, documentId, address }: Intent): Promise<void> => {
  await askBackground({
    type: "open-app",
    tabId,
    search: appSearch(address),
    ...(documentId !== undefined && { documentId }),
  });
  window.close();
};

/** Brings back the page that Better Judge has replaced. */
export const returnToSite = async (tabId: number): Promise<void> => {
  const answer: unknown = await browser.tabs.sendMessage(tabId, RETURN_MESSAGE);
  if (answer !== true) {
    throw new Error(`tabs.sendMessage(return-to-site): ${String(answer)}`);
  }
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
  intent: Intent,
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
