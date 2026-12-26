import { browser } from "@wxt-dev/browser";

import type { JudgeAddress } from "../domain/judge-address.ts";
import type { ExtensionMessage } from "../domain/messages.ts";
import type { AccessDecision } from "../permissions/request-access.ts";

import { clearIntent, saveIntent } from "../background/connection-intent.ts";
import { appSearch } from "../domain/app-address.ts";

const send = async (message: ExtensionMessage): Promise<void> => {
  await browser.runtime.sendMessage(message);
};

export const openApp = async (address: JudgeAddress): Promise<void> => {
  await send({ type: "open-app", search: appSearch(address) });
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

/** The prompt can close the popup at any moment, so the background opens the contest. */
export const finishConnection = async (
  address: JudgeAddress,
  decision: Promise<AccessDecision>,
): Promise<AccessDecision> => {
  const saved = saveIntent(browser, address);
  const [answer] = await Promise.all([decision, saved]);
  if (answer === "granted") {
    await send({ type: "finish-connection" });
    window.close();
  } else {
    await clearIntent(browser);
  }
  return answer;
};
