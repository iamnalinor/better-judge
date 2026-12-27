import { installConnectionRules, type ExtensionApi } from "@better-judge/transport-ext";

import type { ParsedMessage } from "../domain/messages.ts";

import { hasAccess } from "./open-tabs.ts";
import { hostPattern } from "../domain/judge-address.ts";

type Actions = {
  readonly finishConnection: (requestId: string) => Promise<void>;
  readonly replaceInTab: (message: Extract<ParsedMessage, { type: "open-app" }>) => Promise<void>;
  readonly changeSetting: (message: Extract<ParsedMessage, { type: "setting" }>) => Promise<void>;
};

type Sender = { readonly tab?: { readonly url?: string | undefined } };

export const createAnswer =
  (
    api: ExtensionApi & { readonly runtime: { readonly getURL: (path: string) => string } },
    actions: Actions,
  ): ((message: ParsedMessage, sender: Sender) => Promise<boolean>) =>
  async (message, { tab }) => {
    switch (message.type) {
      case "embed": {
        const { origin } = message.address.instance;
        return (
          URL.parse(tab?.url ?? "")?.origin === origin &&
          (await hasAccess(api, hostPattern(message.address.instance)))
        );
      }
      case "has-access": {
        return await api.permissions.contains({ origins: message.origins });
      }
      case "update-rules": {
        if (!(await hasAccess(api, hostPattern({ origin: message.origin })))) {
          return false;
        }
        await installConnectionRules(api, new URL(api.runtime.getURL("/")), message.origin);
        return true;
      }
      case "setting": {
        await actions.changeSetting(message);
        return true;
      }
      case "finish-connection": {
        await actions.finishConnection(message.requestId);
        return true;
      }
      case "open-app": {
        await actions.replaceInTab(message);
        return true;
      }
    }
  };
