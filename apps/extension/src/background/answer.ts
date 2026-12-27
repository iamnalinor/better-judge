import { type ExtensionApi, installConnectionRules } from "@better-judge/transport-ext";

import type { Answer, ParsedMessage } from "../domain/messages.ts";

import { parseFilledLogin } from "../domain/filled-login.ts";
import { hostPattern } from "../domain/judge-address.ts";
import { hasAccess } from "./open-tabs.ts";

type Actions = {
  readonly takeLogin: (tabId: number) => Promise<unknown>;
  readonly finishConnection: (requestId: string) => Promise<void>;
  readonly replaceInTab: (message: Extract<ParsedMessage, { type: "open-app" }>) => Promise<void>;
  readonly changeSetting: (
    message: Extract<ParsedMessage, { type: "setting" | "first-sign-in" }>,
  ) => Promise<void>;
};

type Sender = {
  readonly tab?: { readonly id?: number | undefined; readonly url?: string | undefined };
};

const isJudgeTab = (tab: Sender["tab"], origin: string): boolean =>
  URL.parse(tab?.url ?? "")?.origin === origin;

export const createAnswer =
  (
    api: ExtensionApi & { readonly runtime: { readonly getURL: (path: string) => string } },
    actions: Actions,
  ): ((message: ParsedMessage, sender: Sender) => Promise<Answer>) =>
  async (message, { tab }) => {
    switch (message.type) {
      case "take-login":
      case "embed": {
        const { origin } = message.address.instance;
        const allowed =
          isJudgeTab(tab, origin) && (await hasAccess(api, hostPattern(message.address.instance)));
        if (!allowed || message.type === "embed") {
          return allowed;
        }
        return (
          tab?.id !== undefined && (parseFilledLogin(await actions.takeLogin(tab.id)) ?? false)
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
      case "first-sign-in":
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
