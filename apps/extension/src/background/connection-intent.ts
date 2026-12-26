import type { JudgeAddress } from "../domain/judge-address.ts";

import { appSearch, parseAppAddress } from "../domain/app-address.ts";

const KEY = "connection-intent";
/** Long enough to read the browser prompt, short enough not to surprise the user later. */
export const INTENT_TTL_MS = 120_000;

export type IntentStorage = {
  readonly storage: {
    readonly session: {
      readonly get: (key: string) => Promise<Record<string, unknown>>;
      readonly remove: (key: string) => Promise<void>;
      readonly set: (items: Record<string, unknown>) => Promise<void>;
    };
  };
};

/** Records which contest to open once access is granted: the prompt can close the popup. */
export const saveIntent = async (api: IntentStorage, address: JudgeAddress): Promise<void> => {
  await api.storage.session.set({
    [KEY]: { search: appSearch(address), expiresAt: Date.now() + INTENT_TTL_MS },
  });
};

export const clearIntent = async (api: IntentStorage): Promise<void> => {
  await api.storage.session.remove(KEY);
};

/** Reads the intent without removing it. An expired or damaged one counts as absent. */
export const readIntent = async (api: IntentStorage): Promise<JudgeAddress | undefined> => {
  const items = await api.storage.session.get(KEY);
  const stored = items[KEY];
  if (typeof stored !== "object" || stored === null) {
    return undefined;
  }
  const { expiresAt, search } = stored as { expiresAt?: unknown; search?: unknown };
  if (typeof expiresAt !== "number" || typeof search !== "string" || expiresAt <= Date.now()) {
    return undefined;
  }
  const parsed = parseAppAddress(search);
  return parsed.kind === "ok" ? parsed.address : undefined;
};
