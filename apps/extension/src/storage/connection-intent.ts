import { isInsecureUrl } from "@better-judge/transport-ext";

import type { JudgeAddress } from "../domain/judge-address.ts";

import { isRecord } from "../domain/messages.ts";
import { appSearch, parseAppAddress } from "../domain/app-address.ts";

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

export type Intent = {
  readonly address: JudgeAddress;
  readonly tabId: number;
  readonly documentId?: string;
};

/** A refusal in one window must never cancel another window's request. */
export const saveIntent = async (
  api: IntentStorage,
  { address, tabId, documentId }: Intent,
): Promise<string> => {
  const key = `${PREFIX}${crypto.randomUUID()}`;
  await api.storage.session.set({
    [key]: {
      search: appSearch(address),
      tabId,
      ...(documentId !== undefined && { documentId }),
      expiresAt: Date.now() + INTENT_TTL_MS,
    },
  });
  return key;
};

export const hasNewIntent = (changes: Record<string, { newValue?: unknown }>): boolean =>
  Object.entries(changes).some(
    ([key, change]) => key.startsWith(PREFIX) && change.newValue !== undefined,
  );

const isDocumentId = (id: unknown): id is string | undefined =>
  id === undefined || typeof id === "string";

const parseIntent = (stored: unknown): Intent | undefined => {
  if (!isRecord(stored)) {
    return undefined;
  }
  const { documentId, expiresAt, search, tabId } = stored;
  if (
    typeof expiresAt !== "number" ||
    typeof search !== "string" ||
    typeof tabId !== "number" ||
    !isDocumentId(documentId) ||
    expiresAt <= Date.now()
  ) {
    return undefined;
  }
  const parsed = parseAppAddress(search);
  return parsed.kind === "ok" && !isInsecureUrl(new URL(parsed.address.instance.origin))
    ? { address: parsed.address, tabId, ...(documentId !== undefined && { documentId }) }
    : undefined;
};

/** The background consumes these in its queue, removing only the exact keys it read. */
export const readIntents = async (
  api: IntentStorage,
): Promise<readonly (Intent & { readonly key: string })[]> => {
  const session = api.storage.session;
  const items = await session.get(null);
  const intents = [];
  for (const [key, value] of Object.entries(items)) {
    if (!key.startsWith(PREFIX)) {
      continue;
    }
    const intent = parseIntent(value);
    if (intent === undefined) {
      await session.remove(key);
    } else {
      intents.push({ ...intent, key });
    }
  }
  return intents;
};
