import type { IntentStorage } from "../storage/connection-intent.ts";
import type { OpenTabsApi } from "./open-tabs.ts";

import { isRecord } from "../domain/messages.ts";

type OwnerRecord = {
  readonly tabId: number;
  readonly writer: string;
};

type QuestionOwnerApi = IntentStorage &
  Pick<OpenTabsApi, "tabs"> & {
    readonly runtime: {
      readonly getURL: (path: string) => string;
      readonly sendMessage: (message: unknown) => Promise<unknown>;
    };
  };

const parseOwnerRecord = (value: unknown): OwnerRecord => {
  if (
    isRecord(value) &&
    typeof value["tabId"] === "number" &&
    typeof value["writer"] === "string" &&
    value["writer"] !== ""
  ) {
    return { tabId: value["tabId"], writer: value["writer"] };
  }
  throw new TypeError("Invalid owner");
};

const isMatchingOwner = (value: unknown, tabId: number, writer: string): boolean =>
  isRecord(value) && value["tabId"] === tabId && value["writer"] === writer;

const isDocumentLive = async (
  { runtime, tabs }: Pick<QuestionOwnerApi, "runtime" | "tabs">,
  {
    attempt,
    owner,
    tabUrl,
  }: { readonly attempt: string; readonly owner: OwnerRecord; readonly tabUrl: string | undefined },
): Promise<boolean> => {
  const request = { type: "is-attempt-live", attempt, writer: owner.writer };
  const extensionRoot = runtime.getURL("/");
  const isFirefoxEmbedded =
    extensionRoot.startsWith("moz-extension:") && tabUrl?.startsWith(extensionRoot) !== true;
  try {
    const reply = isFirefoxEmbedded
      ? await tabs.sendMessage(owner.tabId, request)
      : await runtime.sendMessage(request);
    return reply === true;
  } catch {
    return false;
  }
};

const isOwnerLive = async (
  api: QuestionOwnerApi,
  {
    attempt,
    key,
    owner,
  }: { readonly attempt: string; readonly key: string; readonly owner: unknown },
): Promise<boolean> => {
  if (owner === undefined) {
    return false;
  }
  const record = parseOwnerRecord(owner);
  const open = await api.tabs.query({});
  const tab = open.find((item) => item.id === record.tabId && item.discarded !== true);
  if (tab === undefined) {
    await api.storage.session.remove(key);
    return false;
  }
  const isLive = await isDocumentLive(api, { attempt, owner: record, tabUrl: tab.url });
  if (!isLive) {
    await api.storage.session.remove(key);
  }
  return isLive;
};

/** Session storage survives worker suspension. Liveness is verified against the live document. */
export const hasQuestionOwner = async (
  api: QuestionOwnerApi,
  {
    attempt,
    operation,
    writer,
  }: {
    readonly attempt: string;
    readonly operation: "check" | "claim" | "release";
    readonly writer: string;
  },
  tabId: number | undefined,
): Promise<boolean> => {
  if (tabId === undefined) {
    throw new Error("Missing sender tab");
  }
  const { session } = api.storage;
  const key = `question-owner:${attempt}`;
  if (operation === "claim") {
    await session.set({ [key]: { tabId, writer } });
    return true;
  }
  const items = await session.get(null);
  const owner = items[key];
  if (operation === "release") {
    const isOwner = isMatchingOwner(owner, tabId, writer);
    if (isOwner) {
      await session.remove(key);
    }
    return isOwner;
  }
  return await isOwnerLive(api, { attempt, key, owner });
};
