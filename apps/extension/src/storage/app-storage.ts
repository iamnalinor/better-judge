import { APP_PREFIX, THEME_KEY } from "../domain/app-keys.ts";

type Changes = Readonly<Record<string, { readonly newValue?: unknown }>>;

export type AppStorageApi = {
  readonly storage: {
    readonly local: {
      readonly get: (key: null) => Promise<Readonly<Record<string, unknown>>>;
      readonly onChanged: { readonly addListener: (listener: (changes: Changes) => void) => void };
      readonly remove: (key: string) => Promise<void>;
      readonly set: (items: Record<string, unknown>) => Promise<void>;
    };
  };
};

type WebStorage = Pick<Storage, "getItem" | "removeItem" | "setItem">;

const createStorage = (
  items: Map<string, string>,
  save: (key: string, value: string | undefined) => void,
): WebStorage => ({
  getItem: (key) => items.get(key) ?? null,
  removeItem: (key) => {
    items.delete(key);
    save(key, undefined);
  },
  setItem: (key, value) => {
    items.set(key, value);
    save(key, value);
  },
});

/** Lasts as long as the page, like everything else that is only about this tab. */
export const createMemoryStorage = (): WebStorage => createStorage(new Map(), () => undefined);

/**
Stands for `localStorage`. The app lives in a frame on the page of another site, and with
third-party cookies blocked Chrome takes `localStorage` away from it and tells the user so. The
storage of the extension always works. It is asynchronous, so the app reads a copy in memory.
*/
export const openAppStorage = async ({
  storage: { local },
}: AppStorageApi): Promise<WebStorage> => {
  const items = new Map<string, string>();
  const unsaved = new Map<string, number>();
  const put = (key: string, value: unknown): void => {
    if (!key.startsWith(APP_PREFIX)) {
      return;
    }
    const name = key.slice(APP_PREFIX.length);
    // The browser reports our own writes too, and an old one must not undo a newer one.
    if (unsaved.has(name)) {
      return;
    }
    if (typeof value === "string") {
      items.set(name, value);
    } else {
      items.delete(name);
    }
  };
  // Other tabs change the same data.
  local.onChanged.addListener((changes) => {
    for (const [key, { newValue }] of Object.entries(changes)) {
      put(key, newValue);
    }
  });
  try {
    const saved = await local.get(null);
    for (const [key, value] of Object.entries(saved)) {
      put(key, value);
    }
  } catch {
    // The app works without its saved data.
  }
  const write = async (name: string, value: string | undefined): Promise<void> => {
    unsaved.set(name, (unsaved.get(name) ?? 0) + 1);
    const key = `${APP_PREFIX}${name}`;
    try {
      await (value === undefined ? local.remove(key) : local.set({ [key]: value }));
    } catch {
      // The storage is full: the data stays in memory until the page is closed.
    }
    const left = (unsaved.get(name) ?? 1) - 1;
    if (left === 0) {
      unsaved.delete(name);
    } else {
      unsaved.set(name, left);
    }
  };
  return createStorage(items, (name, value) => {
    void write(name, value);
  });
};

/** The theme chosen in the app, for the other pages of the extension. */
export const readSavedTheme = async ({
  storage,
}: {
  readonly storage: {
    readonly local: { readonly get: (key: string) => Promise<Readonly<Record<string, unknown>>> };
  };
}): Promise<string | undefined> => {
  const key = `${APP_PREFIX}${THEME_KEY}`;
  const items = await storage.local.get(key);
  const theme = items[key];
  return typeof theme === "string" ? theme : undefined;
};
