import { APP_PREFIX, THEME_KEY } from "../domain/app-keys.ts";
import {
  failureSummary,
  storageFailure,
  type StorageFailure,
  writeFailure,
} from "./storage-failures.ts";
import { createStorage } from "./web-storage.ts";

type Changes = Readonly<Record<string, { readonly newValue?: unknown }>>;

export type AppStorageApi = {
  readonly storage: {
    readonly local: {
      readonly get: (key: null | string) => Promise<Readonly<Record<string, unknown>>>;
      readonly onChanged: { readonly addListener: (listener: (changes: Changes) => void) => void };
    };
  };
};

/**
Documents hold separate copies, so `changeItem` checks the shared value before it changes it. The
copy follows the shared value. A conflict returns false and a storage failure rejects.
*/
export type AppStorage = Storage & {
  readonly changeItem: Operations["write"];
};

type Operations = {
  /** Tells whether the stored value allowed the write. */
  readonly write: (
    name: string,
    value: null | string,
    expected?: { readonly value: null | string },
  ) => Promise<boolean>;
  readonly onChange?: (name: string) => void;
  readonly onExternalChange?: (name: string) => void;
  readonly onUnsaved: (isActive: boolean) => void;
  readonly report: (failure: string | undefined) => void;
};

const put = (items: Map<string, string>, key: string, value: unknown): void => {
  const name = key.slice(APP_PREFIX.length);
  if (typeof value === "string") {
    items.set(name, value);
  } else {
    items.delete(name);
  }
};

/** Subscribe before reading. Changes, including deletions, take precedence over the initial snapshot. */
const loadItems = async (
  local: AppStorageApi["storage"]["local"],
  items: Map<string, string>,
  refresh: (key: string) => void,
): Promise<void> => {
  let touched: Set<string> | undefined = new Set();
  local.onChanged.addListener((changes) => {
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (!key.startsWith(APP_PREFIX)) {
        continue;
      }
      if (touched === undefined) {
        refresh(key);
      } else {
        touched.add(key);
        put(items, key, newValue);
      }
    }
  });
  const saved = await local.get(null);
  for (const [key, value] of Object.entries(saved)) {
    if (key.startsWith(APP_PREFIX) && !touched.has(key)) {
      put(items, key, value);
    }
  }
  touched = undefined;
};

/** Reports failed reads and writes, and whether any edit exists only in this document. */
const createStatus = ({ report, onUnsaved }: Pick<Operations, "onUnsaved" | "report">) => {
  const unsaved = new Set<string>();
  const failures = new Map<string, StorageFailure>();
  const status = (key: string, failure?: StorageFailure): void => {
    if (failure !== undefined) {
      failures.set(key, failure);
    } else if (!failures.delete(key)) {
      return;
    }
    report(failureSummary(failures.values()));
  };
  const writeStatus = (key: string, failure?: "unsaved" | StorageFailure): void => {
    const wasUnsaved = unsaved.size > 0;
    if (failure === "unsaved") {
      unsaved.add(key);
    } else {
      unsaved.delete(key);
    }
    const hasUnsaved = unsaved.size > 0;
    if (wasUnsaved !== hasUnsaved) {
      onUnsaved(hasUnsaved);
    }
    status(key, failure === "unsaved" ? undefined : failure);
  };
  return { status, writeStatus };
};

const syncKey = (
  items: Map<string, string>,
  key: string,
  {
    value,
    onChange,
    onExternalChange,
  }: {
    readonly value: unknown;
    readonly onChange: Operations["onChange"];
    readonly onExternalChange: Operations["onExternalChange"];
  },
): void => {
  const name = key.slice(APP_PREFIX.length);
  const previous = items.get(name);
  put(items, key, value);
  if (previous === items.get(name)) {
    return;
  }
  onChange?.(name);
  onExternalChange?.(name);
};

const createChangeItem =
  ({
    items,
    refresh,
    storage,
    write,
  }: {
    readonly items: Map<string, string>;
    readonly refresh: (key: string) => Promise<void>;
    readonly storage: Storage;
    readonly write: Operations["write"];
  }): AppStorage["changeItem"] =>
  async (name, value, expected) => {
    const key = APP_PREFIX + name;
    try {
      const isWritten = await write(name, value, expected);
      if (isWritten) {
        put(items, key, value);
      }
      await refresh(key);
      return isWritten;
    } catch (error) {
      // The write can succeed even when the reply about it is lost.
      await refresh(key);
      if (storage.getItem(name) === value) {
        return true;
      }
      throw error;
    }
  };

/** Read the current value instead of trusting the order of local and foreign change events.
A pending or failed write owns the in-memory copy until the latest edit succeeds. */
export const openAppStorage = async (
  { storage: { local } }: AppStorageApi,
  { write, report, onChange, onExternalChange, onUnsaved }: Operations,
): Promise<AppStorage> => {
  const items = new Map<string, string>();
  const pending = new Map<string, symbol>();
  const reading = new Map<string, symbol>();
  const { status, writeStatus } = createStatus({ report, onUnsaved });
  const refresh = async (key: string, isExternal = false): Promise<void> => {
    if (pending.has(key)) {
      return;
    }
    const revision = Symbol();
    reading.set(key, revision);
    try {
      const saved = await local.get(key);
      if (reading.get(key) === revision) {
        syncKey(items, key, {
          value: saved[key],
          onChange,
          onExternalChange: isExternal ? onExternalChange : undefined,
        });
        status(key);
      }
    } catch (error) {
      if (reading.get(key) === revision) {
        status(key, storageFailure(key, "get", error));
      }
    }
  };
  await loadItems(local, items, (key) => {
    void refresh(key, true);
  });
  const beginSave = (name: string): { readonly key: string; readonly revision: symbol } => {
    const revision = Symbol();
    const key = APP_PREFIX + name;
    reading.delete(key);
    pending.set(key, revision);
    if (key.startsWith(`${APP_PREFIX}bj:draft:`)) {
      writeStatus(key, "unsaved");
    }
    return { key, revision };
  };
  const save = async (name: string, value: null | string): Promise<void> => {
    const { key, revision } = beginSave(name);
    try {
      await write(name, value);
    } catch (error) {
      if (pending.get(key) === revision) {
        writeStatus(key, writeFailure(key, value, error) ?? "unsaved");
      }
      return;
    }
    if (pending.get(key) !== revision) {
      return;
    }

    pending.delete(key);
    writeStatus(key);
    await refresh(key);
  };
  const storage = createStorage(items, (name, value) => {
    void save(name, value);
  });
  return Object.assign(storage, {
    changeItem: createChangeItem({ items, refresh, storage, write }),
  });
};

export const readSavedTheme = async ({ storage }: AppStorageApi): Promise<string | undefined> => {
  const key = APP_PREFIX + THEME_KEY;
  const items = await storage.local.get(key);
  const theme = items[key];
  return theme === "light" || theme === "dark" ? theme : undefined;
};
