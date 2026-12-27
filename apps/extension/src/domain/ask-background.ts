import { browser } from "@wxt-dev/browser";

import { backgroundReply } from "../background-reply.ts";
import type { ExtensionMessage } from "./messages.ts";

export const hasConfirmed = async (message: ExtensionMessage): Promise<boolean> => {
  const answer = backgroundReply(await browser.runtime.sendMessage(message));
  if (typeof answer !== "boolean") {
    throw new TypeError(`${message.type}: ${String(answer)}`);
  }
  return answer;
};

export const askBackground = async (message: ExtensionMessage): Promise<void> => {
  if (!(await hasConfirmed(message))) {
    throw new Error(`${message.type}: false`);
  }
};
