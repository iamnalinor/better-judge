import { browser } from "@wxt-dev/browser";

import type { ExtensionMessage } from "./messages.ts";

import { hasAcknowledged } from "../background-reply.ts";

export const hasConfirmed = async (message: ExtensionMessage): Promise<boolean> => {
  return hasAcknowledged(await browser.runtime.sendMessage(message));
};

export const askBackground = async (message: ExtensionMessage): Promise<void> => {
  hasAcknowledged(await browser.runtime.sendMessage(message), true);
};
