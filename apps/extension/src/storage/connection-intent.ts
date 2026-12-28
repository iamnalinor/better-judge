import type { TabTarget } from "../domain/page-report.ts";

import { appSearch, parseAppAddress } from "../domain/app-address.ts";
import { isJudgeServer } from "../domain/judge-address.ts";
import { isRecord } from "../domain/messages.ts";

const PREFIX = "connection-intent:";
// Separate from the request so a concurrent cancellation cannot be overwritten by approval.
const APPROVED = "approved:";
export const approvalKey = (key: string): string => APPROVED + key;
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

export type Intent = TabTarget & {
  readonly key: string;
  readonly expiresAt: number;
  readonly manualOnly?: boolean;
};

/** A refusal in one window must never cancel another window's request. */
export const saveIntent = async (
  api: IntentStorage,
  { address, tabId, token, documentId }: TabTarget,
): Promise<string> => {
  const key = `${PREFIX}${crypto.randomUUID()}`;
  await api.storage.session.set({
    [key]: {
      search: appSearch(address),
      tabId,
      token,
      ...(documentId !== undefined && { documentId }),
      expiresAt: Date.now() + INTENT_TTL_MS,
    },
  });
  return key;
};

/** Keeps an intent deliverable by explicit popup request while stopping automatic grants. */
export const disableAutoIntent = async (api: IntentStorage, intent: Intent): Promise<void> => {
  const { address, documentId, expiresAt, key, tabId, token } = intent;
  const items = await api.storage.session.get(null);
  if (!Object.hasOwn(items, key)) {
    return;
  }
  await api.storage.session.set({
    [key]: {
      search: appSearch(address),
      tabId,
      token,
      ...(documentId !== undefined && { documentId }),
      expiresAt,
      manualOnly: true,
    },
  });
};

export const cancelIntents = async (
  api: IntentStorage,
  shouldCancel: (intent: Intent) => Promise<boolean>,
): Promise<void> => {
  const { waiting } = await readIntents(api);
  await Promise.all(
    waiting.map(async (item) => {
      if (!(await shouldCancel(item))) {
        return;
      }
      await api.storage.session.remove(item.key);
      await api.storage.session.remove(approvalKey(item.key));
    }),
  );
};

export const hasNewIntent = (changes: Record<string, { newValue?: unknown }>): boolean =>
  Object.entries(changes).some(
    ([key, change]) =>
      key.startsWith(PREFIX) &&
      isRecord(change.newValue) &&
      "search" in change.newValue &&
      change.newValue["manualOnly"] !== true,
  );

const hasId = (id: unknown): id is string => typeof id === "string" && id !== "";

const parseTarget = (stored: Record<string, unknown>): TabTarget | undefined => {
  const { documentId, search, tabId, token } = stored;
  if (
    typeof search !== "string" ||
    typeof tabId !== "number" ||
    !hasId(token) ||
    (documentId !== undefined && !hasId(documentId))
  ) {
    return undefined;
  }
  const parsed = parseAppAddress(search);
  return parsed.kind === "ok" && isJudgeServer(new URL(parsed.address.instance.origin))
    ? { address: parsed.address, tabId, token, ...(documentId !== undefined && { documentId }) }
    : undefined;
};

const parseIntent = (key: string, value: unknown): Intent | undefined | { done: true } => {
  if (
    !isRecord(value) ||
    typeof value["expiresAt"] !== "number" ||
    value["expiresAt"] <= Date.now()
  ) {
    return undefined;
  }
  if (value["done"] === true) {
    return { done: true };
  }
  const target = parseTarget(value);
  return target === undefined
    ? undefined
    : {
        ...target,
        key,
        expiresAt: value["expiresAt"],
        ...(value["manualOnly"] === true && { manualOnly: true }),
      };
};

const readApprovals = async (
  session: IntentStorage["storage"]["session"],
  items: Record<string, unknown>,
) => {
  const approved = new Set<string>();
  for (const [key, value] of Object.entries(items)) {
    if (key.startsWith(APPROVED + PREFIX)) {
      if (typeof value !== "number" || value <= Date.now()) {
        await session.remove(key);
      } else {
        approved.add(key.slice(APPROVED.length));
      }
    }
  }
  return approved;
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
    const item = parseIntent(key, value);
    if (item === undefined) {
      await session.remove(key);
    } else if ("done" in item) {
      completed.add(key);
    } else {
      waiting.push(item);
    }
  }
  return { waiting, completed, approved: await readApprovals(session, items) };
};
