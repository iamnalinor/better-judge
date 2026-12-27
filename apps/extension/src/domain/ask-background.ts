import { browser } from "@wxt-dev/browser";

import type { ExtensionMessage } from "./messages.ts";

import { backgroundReply } from "../background-reply.ts";

export const hasConfirmed = async (message: ExtensionMessage): Promise<boolean> => {
  return backgroundReply(await browser.runtime.sendMessage(message));
};

export const askBackground = async (message: ExtensionMessage): Promise<void> => {
  backgroundReply(await browser.runtime.sendMessage(message), true);
};
