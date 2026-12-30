import { safeDiagnostic } from "@better-judge/transport-ext";

import type { IntentStorage } from "../storage/connection-intent.ts";

import { diagnostic } from "../domain/diagnostic.ts";
import { type Answer, isRecord } from "../domain/messages.ts";
import { failureSummary, type StorageFailure } from "../storage/storage-failures.ts";

const GLOBAL_KEY = "startup-error:global";
const TAB_PREFIX = "startup-error:tab:";
const ERROR_TTL_MS = 300_000;

type ErrorStorageApi = IntentStorage & {
  readonly tabs: {
    readonly query: (query: object) => Promise<readonly { readonly id?: number | undefined }[]>;
  };
};

const tabKey = (tabId: number): string => `${TAB_PREFIX}${tabId}`;

const readStored = (value: unknown, now: number): string | undefined =>
  isRecord(value) &&
  typeof value["error"] === "string" &&
  typeof value["expiresAt"] === "number" &&
  value["expiresAt"] > now
    ? value["error"]
    : undefined;

const persist = async (api: ErrorStorageApi, key: string, error: string): Promise<void> => {
  try {
    await api.storage.session.set({ [key]: { error, expiresAt: Date.now() + ERROR_TTL_MS } });
  } catch {
    // Keep the in-memory copy if session storage rejects.
  }
};

const removeQuietly = async (api: ErrorStorageApi, key: string): Promise<void> => {
  try {
    await api.storage.session.remove(key);
  } catch {
    // Ignore cleanup errors when session storage is unavailable.
  }
};

const takeStored = async (api: ErrorStorageApi, key: string): Promise<string | undefined> => {
  const items = await api.storage.session.get(null);
  const now = Date.now();
  let found: string | undefined;
  for (const [entryKey, value] of Object.entries(items)) {
    if (entryKey !== GLOBAL_KEY && !entryKey.startsWith(TAB_PREFIX)) {
      continue;
    }
    const text = readStored(value, now);
    if (text === undefined || entryKey === key) {
      await api.storage.session.remove(entryKey);
    }
    if (entryKey === key) {
      found = text;
    }
  }
  return found;
};

const takeTabError = async (api: ErrorStorageApi, errors: Map<number, string>): Promise<Answer> => {
  const [tab] = await api.tabs.query({ active: true, lastFocusedWindow: true });
  const id = tab?.id;
  if (id === undefined) {
    return true;
  }
  const error = errors.get(id);
  errors.delete(id);
  const stored = await takeStored(api, tabKey(id));
  const resolved = error ?? stored;
  return resolved === undefined ? true : { error: resolved };
};

export const createBackgroundErrors = (api: ErrorStorageApi) => {
  let pending: string | undefined;
  const failures = new Map<string, StorageFailure>();
  const errors = new Map<number, string>();
  return {
    report: (error: unknown) => {
      const text = safeDiagnostic(error);
      pending = text;
      void persist(api, GLOBAL_KEY, text);
    },
    reportWrite: (id: string, failure?: StorageFailure) => {
      if (failure === undefined) {
        failures.delete(id);
      } else {
        failures.set(id, failure);
      }
    },
    reportTab: (tabId: number, error: unknown) => {
      const text = safeDiagnostic(error);
      errors.set(tabId, text);
      void persist(api, tabKey(tabId), text);
    },
    forgetTab: (tabId: number) => {
      errors.delete(tabId);
      void removeQuietly(api, tabKey(tabId));
    },
    take: async (): Promise<Answer> => {
      const storedGlobal = await takeStored(api, GLOBAL_KEY);
      const general = pending ?? storedGlobal;
      if (general !== undefined || failures.size > 0) {
        const error = [general, failureSummary(failures.values())].filter(Boolean).join("\n");
        failures.clear();
        pending = undefined;
        return { error };
      }
      return await takeTabError(api, errors);
    },
  };
};

export type BackgroundErrors = ReturnType<typeof createBackgroundErrors>;

export const reply = async (
  respond: (answer: Answer) => void,
  operation: string,
  result: Promise<Answer>,
): Promise<void> => {
  try {
    respond(await result);
  } catch (error) {
    respond({
      error:
        operation === "app-write" || operation === "first-sign-in"
          ? safeDiagnostic(error)
          : diagnostic(operation, error),
    });
  }
};

export const hasRecordedFailure = (
  errors: Pick<BackgroundErrors, "reportTab">,
  sender: { readonly tab?: { readonly id?: number | undefined } },
  message: unknown,
): boolean => {
  if (
    isRecord(message) &&
    message["type"] === "startup-error" &&
    sender.tab?.id !== undefined &&
    typeof message["error"] === "string"
  ) {
    errors.reportTab(sender.tab.id, message["error"]);
    return true;
  }
  return false;
};
