import { browser } from "@wxt-dev/browser";

import type { ExtensionMessage } from "./messages.ts";

import { backgroundReply } from "../background-reply.ts";

export const askBackground = async (message: ExtensionMessage): Promise<void> => {
  if (backgroundReply(await browser.runtime.sendMessage(message)) !== true)
    throw new Error(`${message.type}: unexpected reply`);
};
