import type { TabTarget } from "../domain/page-report.ts";

import { appSearch, parseAppAddress } from "../domain/app-address.ts";
import { isJudgeServer } from "../domain/judge-address.ts";
import { isRecord } from "../domain/messages.ts";

const PREFIX = "connection-intent:";
export const INTENT_TTL_MS = 120_000;

export type IntentStorage = {
  readonly storage: {
    readonly session: {
      readonly get: (key: null) => Promise<Record<string, unknown>>;
      readonly remove: (key: string) => Promise<void>;
      readonly set: (items: Record<string, unknown>) => Promise<void>;
    };
  };
};

export type Intent = TabTarget & { readonly key:string; readonly expiresAt:number };

/** A refusal in one window must never cancel another window's request. */
export const saveIntent = async (
  api: IntentStorage,
  { address, tabId, token, documentId }: TabTarget,
): Promise<string> => {
  const key = `${PREFIX}${crypto.randomUUID()}`;
  await api.storage.session.set({
    [key]: {
      search: appSearch(address),
      tabId, token,
      ...(documentId !== undefined && { documentId }),
      expiresAt: Date.now() + INTENT_TTL_MS,
    },
  });
  return key;
};

export const hasNewIntent = (changes: Record<string, { newValue?: unknown }>): boolean =>
  Object.entries(changes).some(
    ([key, change]) => key.startsWith(PREFIX) && isRecord(change.newValue) && "search" in change.newValue,
  );

const parseTarget = (stored: Record<string,unknown>): TabTarget | undefined => {
  const { documentId, search, tabId, token } = stored;
  if (
    typeof search !== "string" ||
    typeof tabId !== "number" ||
    typeof token !== "string" || token === "" ||
    (documentId !== undefined && (typeof documentId !== "string" || documentId === ""))
  ) {
    return undefined;
  }
  const parsed = parseAppAddress(search);
  return parsed.kind === "ok" && isJudgeServer(new URL(parsed.address.instance.origin))
    ? { address: parsed.address, tabId, token, ...(documentId !== undefined && { documentId }) }
    : undefined;
};

/** A completed request retains only an acknowledgement until the original deadline. */
export const readIntents = async (api: IntentStorage) => {
  const session = api.storage.session;
  const items = await session.get(null);
  const waiting: Intent[] = [];
  const completed = new Set<string>();
  for (const [key, value] of Object.entries(items)) {
    if (!key.startsWith(PREFIX)) {
      continue;
    }
    if (isRecord(value) && typeof value["expiresAt"] === "number" && value["expiresAt"] > Date.now()) {
      if (value["done"] === true) {
        completed.add(key);
        continue;
      }
      const target = parseTarget(value);
      if (target !== undefined) {
        waiting.push({ ...target, key, expiresAt:value["expiresAt"] });
        continue;
      }
    }
    await session.remove(key);
  }
  return {waiting,completed};
};
