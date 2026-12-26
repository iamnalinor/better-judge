import { browser } from "@wxt-dev/browser";

import { safeDiagnostic } from "@better-judge/transport-ext";

import type { AccessDecision } from "../permissions/request-access.ts";

import { RETURN_MESSAGE } from "../domain/messages.ts";
import { askBackground } from "../domain/ask-background.ts";
import { type Intent, saveIntent } from "../storage/connection-intent.ts";

export const openApp = async (tabId: number): Promise<void> => {
  await askBackground({ type: "open-app", tabId });
  window.close();
};

export const returnToSite = async (tabId: number): Promise<void> => {
  await browser.tabs.sendMessage(tabId, RETURN_MESSAGE);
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
  const [answer, key] = await Promise.allSettled([decision, saved]);
  if (key.status === "rejected") {
    throw key.reason instanceof Error ? key.reason : new Error(safeDiagnostic(key.reason));
  }
  if (answer.status === "fulfilled" && answer.value === "granted") {
    window.close();
    return "granted";
  }
  await browser.storage.session.remove(key.value);
  if (answer.status === "rejected") {
    throw answer.reason instanceof Error ? answer.reason : new Error(safeDiagnostic(answer.reason));
  }
  return "denied";
};
