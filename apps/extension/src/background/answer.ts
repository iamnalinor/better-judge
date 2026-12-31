import { type ExtensionApi, installConnectionRules } from "@better-judge/transport-ext";

import type { Answer, ParsedMessage } from "../domain/messages.ts";
import type { IntentStorage } from "../storage/connection-intent.ts";
import type { Expected } from "./app-writes.ts";

import { hasAcknowledged } from "../background-reply.ts";
import { appSearch, parseAppAddress } from "../domain/app-address.ts";
import { parseLoginHandover } from "../domain/filled-login.ts";
import { hostPattern, type JudgeAddress } from "../domain/judge-address.ts";
import { hasAccess, type OpenTabsApi } from "./open-tabs.ts";
import { hasQuestionOwner } from "./question-owner.ts";

type Actions = {
  readonly account: (
    message: Extract<ParsedMessage, { type: "account-read" | "account-write" }>,
    url: string | undefined,
  ) => Promise<Answer>;
  readonly write: (
    name: string,
    value: null | string,
    options: { readonly expected?: Expected | undefined; readonly writer: string },
  ) => Promise<boolean>;
  readonly takeLogin: (
    tabId: number,
    request: { type: "take-login"; search: string; nonce: string },
  ) => Promise<unknown>;
  readonly finishConnection: (requestId: string) => Promise<void>;
  readonly changeSetting: (
    message: Extract<
      ParsedMessage,
      { type: "access-mode" | "first-sign-in" | "interface-language" | "setting" }
    >,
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

/** A stuck storage backend must not trap a participant or bypass the live guard. */
const waitForWrites = async (tasks: Promise<unknown>[]): Promise<void> => {
  if (tasks.length === 0) {
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, 2000);
  });
  try {
    await Promise.race([Promise.allSettled(tasks), deadline]);
  } finally {
    clearTimeout(timer);
  }
};

type Messaging = Pick<OpenTabsApi, "tabs"> & {
  readonly runtime: {
    readonly getURL: (path: string) => string;
    readonly sendMessage: (message: unknown) => Promise<unknown>;
  };
};

/** Snapshot only writes the background has already accepted from this tab. */
const trackWrites = (write: Actions["write"], { runtime, tabs }: Messaging) => {
  const pending = new Map<Promise<unknown>, number | undefined>();
  return async (
    message: Extract<ParsedMessage, { type: "app-write" | "flush-app" }>,
    tab: Sender["tab"],
  ): Promise<boolean> => {
    if (message.type === "flush-app") {
      const tasks = [...pending].filter(([, id]) => id === message.tabId).map(([task]) => task);
      await waitForWrites(tasks);
      // A restarted background has no record of earlier refusals. Ask the live document.
      if (message.writer === undefined) {
        return true;
      }
      const request = { type: "is-saved", writer: message.writer };
      // Firefox routes embedded extension documents like content scripts.
      const reply = runtime.getURL("/").startsWith("moz-extension:")
        ? await tabs.sendMessage(message.tabId, request)
        : await runtime.sendMessage(request);
      return hasAcknowledged(reply);
    }
    const task = write(message.name, message.value, message);
    pending.set(task, tab?.id);
    try {
      return await task;
    } finally {
      pending.delete(task);
    }
  };
};

const createRuleUpdater =
  (api: ExtensionApi & Messaging) =>
  async (origin: string, { tab, url = "" }: Sender): Promise<boolean> => {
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

const createFrameAnswer =
  (api: ExtensionApi & Messaging, takeLogin: Actions["takeLogin"]) =>
  async (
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
    const result = await takeLogin(tab.id, request);
    return result === true ? true : (parseLoginHandover(result) ?? false);
  };

const createConnectionAnswer = (api: ExtensionApi & Messaging, actions: Actions) => {
  type ConnectionMessage = Extract<
    ParsedMessage,
    {
      type:
        | "access-mode"
        | "finish-connection"
        | "first-sign-in"
        | "has-access"
        | "interface-language"
        | "setting"
        | "update-rules";
    }
  >;
  const hasUpdatedRules = createRuleUpdater(api);
  return async (message: ConnectionMessage, sender: Sender): Promise<Answer> => {
    if (message.type === "has-access") {
      return await api.permissions.contains({ origins: message.origins });
    }
    if (message.type === "update-rules") {
      return await hasUpdatedRules(message.origin, sender);
    }
    if (message.type === "finish-connection") {
      await actions.finishConnection(message.requestId);
      return true;
    }
    await actions.changeSetting(message);
    return true;
  };
};

export const createAnswer = (
  api: ExtensionApi & IntentStorage & Messaging,
  actions: Actions,
): ((message: ParsedMessage, sender: Sender) => Promise<Answer>) => {
  const hasSaved = trackWrites(actions.write, api);
  const answerConnection = createConnectionAnswer(api, actions);
  const answerFrame = createFrameAnswer(api, actions.takeLogin);
  return async (message, sender) => {
    if (message.type === "account-read" || message.type === "account-write") {
      return await actions.account(message, sender.url);
    }
    if (message.type === "question-owner") {
      return await hasQuestionOwner(api, message, sender.tab?.id);
    }
    if (message.type === "flush-app" || message.type === "app-write") {
      return await hasSaved(message, sender.tab);
    }
    if (message.type === "take-login" || message.type === "embed") {
      return await answerFrame(message, sender.tab);
    }
    return await answerConnection(message, sender);
  };
};
