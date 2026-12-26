import type { ExtensionApi } from "@better-judge/transport-ext";

import type { ParsedMessage } from "../domain/messages.ts";

import { hostPattern } from "../domain/judge-address.ts";

type Actions = {
  readonly finishConnection: () => void;
  readonly openApp: (tabId: number) => Promise<void>;
};

type Sender = { readonly tab?: { readonly url?: string | undefined } };

/** Answers the pages of the extension. */
export const createAnswer =
  (
    { declarativeNetRequest, permissions }: ExtensionApi,
    { finishConnection, openApp }: Actions,
  ): ((message: ParsedMessage, sender: Sender) => Promise<boolean>) =>
  async (message, { tab }) => {
    switch (message.type) {
      case "setting": return false;
      case "embed": {
        // Another site may not show the app: it could steal clicks and passwords.
        const { instance } = message.address;
        return (
          URL.parse(tab?.url ?? "")?.origin === instance.origin &&
          (await permissions.contains({ origins: [hostPattern(instance)] }))
        );
      }
      case "has-access": {
        return await permissions.contains({ origins: message.origins });
      }
      case "update-rules": {
        await declarativeNetRequest.updateSessionRules(message.rules);
        return true;
      }
      case "finish-connection": {
        finishConnection();
        return true;
      }
      case "open-app": {
        await openApp(message.tabId);
        return true;
      }
    }
  };
