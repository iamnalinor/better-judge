import { type ExtensionApi, installConnectionRules } from "@better-judge/transport-ext";

import type { Answer, ParsedMessage } from "../domain/messages.ts";

import { appSearch } from "../domain/app-address.ts";
import { parseFilledLogin } from "../domain/filled-login.ts";
import { hostPattern } from "../domain/judge-address.ts";
import { hasAccess } from "./open-tabs.ts";

type Actions = {
  readonly write: (name: string, value: null | string) => Promise<void>;
  readonly takeLogin: (
    tabId: number,
    request: { type: "take-login"; search: string; nonce: string },
  ) => Promise<unknown>;
  readonly finishConnection: (requestId: string) => Promise<void>;
  readonly replaceInTab: (message: Extract<ParsedMessage, { type: "open-app" }>) => Promise<void>;
  readonly changeSetting: (
    message: Extract<ParsedMessage, { type: "first-sign-in" | "setting" }>,
  ) => Promise<void>;
};

type Sender = {
  readonly tab?: { readonly id?: number | undefined; readonly url?: string | undefined };
};

const isJudgeTab = (tab: Sender["tab"], origin: string): boolean =>
  URL.parse(tab?.url ?? "")?.origin === origin;

export const createAnswer = (
  api: ExtensionApi & { readonly runtime: { readonly getURL: (path: string) => string } },
  actions: Actions,
): ((message: ParsedMessage, sender: Sender) => Promise<Answer>) => {
  const hasUpdatedRules = async (origin: string): Promise<boolean> => {
    if (!(await hasAccess(api, hostPattern({ origin })))) {
      return false;
    }
    await installConnectionRules(api, new URL(api.runtime.getURL("/")), origin);
    return true;
  };
  const answerFrame = async (
    message: Extract<ParsedMessage, { type: "embed" | "take-login" }>,
    tab: Sender["tab"],
  ): Promise<Answer> => {
    const { instance } = message.address;
    if (!isJudgeTab(tab, instance.origin) || !(await hasAccess(api, hostPattern(instance)))) {
      return false;
    }
    if (message.type === "embed") {
      return true;
    }
    if (tab?.id === undefined) {
      return false;
    }
    const request = {
      type: message.type,
      search: appSearch(message.address),
      nonce: message.nonce,
    } as const;
    return parseFilledLogin(await actions.takeLogin(tab.id, request)) ?? false;
  };
  return async (message, { tab }) => {
    switch (message.type) {
      case "app-write": {
        await actions.write(message.name, message.value);
        return true;
      }
      case "take-login":
      case "embed": {
        return await answerFrame(message, tab);
      }
      case "has-access": {
        return await api.permissions.contains({ origins: message.origins });
      }
      case "update-rules": {
        return await hasUpdatedRules(message.origin);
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
};
