import { type ExtensionApi, installConnectionRules } from "@better-judge/transport-ext";

import type { Answer, ParsedMessage } from "../domain/messages.ts";

import { appSearch, parseAppAddress } from "../domain/app-address.ts";
import { parseFilledLogin } from "../domain/filled-login.ts";
import { hostPattern, type JudgeAddress } from "../domain/judge-address.ts";
import { hasAccess } from "./open-tabs.ts";

type Actions = {
  readonly write: (name: string, value: null | string, writer: string) => Promise<void>;
  readonly takeLogin: (
    tabId: number,
    request: { type: "take-login"; search: string; nonce: string },
  ) => Promise<unknown>;
  readonly finishConnection: (requestId: string) => Promise<void>;
  readonly changeSetting: (
    message: Extract<ParsedMessage, { type: "first-sign-in" | "setting" }>,
  ) => Promise<void>;
};

type Sender = {
  readonly url?: string;
  readonly tab?: { readonly id?: number | undefined; readonly url?: string | undefined };
};

const isJudgeTab = (
  tab: Sender["tab"],
  { origin, entryPath }: JudgeAddress["instance"],
): boolean => {
  const url = URL.parse(tab?.url ?? "");
  return url?.origin === origin && url.pathname === entryPath;
};

/** Snapshot only writes the background has already accepted from this tab. */
const trackWrites = (write: Actions["write"]) => {
  const pending = new Map<Promise<void>, number | undefined>();
  return async (
    message: Extract<ParsedMessage, { type: "app-write" | "flush-app" }>,
    tab: Sender["tab"],
  ): Promise<void> => {
    if (message.type === "flush-app") {
      const tasks = [...pending].filter(([, id]) => id === message.tabId).map(([task]) => task);
      await Promise.allSettled(tasks);
      return;
    }
    const task = write(message.name, message.value, message.writer);
    pending.set(task, tab?.id);
    try {
      await task;
    } finally {
      pending.delete(task);
    }
  };
};

export const createAnswer = (
  api: ExtensionApi & { readonly runtime: { readonly getURL: (path: string) => string } },
  actions: Actions,
): ((message: ParsedMessage, sender: Sender) => Promise<Answer>) => {
  const handleWrite = trackWrites(actions.write);
  const hasUpdatedRules = async (origin: string, { tab, url = "" }: Sender): Promise<boolean> => {
    const parsed = parseAppAddress(new URL(url).search);
    if (
      parsed.kind !== "ok" ||
      parsed.address.instance.origin !== origin ||
      !isJudgeTab(tab, parsed.address.instance)
    ) {
      throw new Error("Unexpected judge origin");
    }
    if (!(await hasAccess(api, hostPattern({ origin })))) {
      throw new Error("Missing host permission");
    }
    await installConnectionRules(api, new URL(api.runtime.getURL("/")), origin);
    return true;
  };
  const answerFrame = async (
    message: Extract<ParsedMessage, { type: "embed" | "take-login" }>,
    tab: Sender["tab"],
  ): Promise<Answer> => {
    const { instance } = message.address;
    if (!isJudgeTab(tab, instance) || !(await hasAccess(api, hostPattern(instance)))) {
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
    const result = await actions.takeLogin(tab.id, request);
    return result === true ? true : (parseFilledLogin(result) ?? false);
  };
  return async (message, sender) => {
    switch (message.type) {
      case "flush-app":
      case "app-write": {
        await handleWrite(message, sender.tab);
        return true;
      }
      case "take-login":
      case "embed": {
        return await answerFrame(message, sender.tab);
      }
      case "has-access": {
        return await api.permissions.contains({ origins: message.origins });
      }
      case "update-rules": {
        return await hasUpdatedRules(message.origin, sender);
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
    }
  };
};
