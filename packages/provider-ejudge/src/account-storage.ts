import { z } from "zod";

import type { InstanceRef, UserIdentity } from "@better-judge/contract";

import type { EjudgeAccountSnapshot, EjudgeAccountSnapshots } from "./account.ts";

const HEX_SESSION = /^[\da-f]{16}$/u;

const storedAccountSchema = z.object({
  instance: z.object({
    origin: z.string().min(1),
    entryPath: z.string().min(1),
  }),
  user: z.object({
    id: z.string().min(1),
    login: z.string().min(1),
    displayName: z.string().min(1),
  }),
  pair: z.object({
    SID: z.string().regex(HEX_SESSION),
    EJSID: z.string().regex(HEX_SESSION),
  }),
});

export type WebStorageAccountStore = EjudgeAccountSnapshots & {
  /** Commits the staged snapshot for an accepted user identity into storage. */
  readonly accept: (user: UserIdentity) => void;
  /** Monotonic counter incremented on every external storage change for this key. */
  readonly captureVersion: () => number;
  /** Clears any stored account snapshot unconditionally (for example when switching accounts). */
  readonly clear: () => void;
  /** Subscribes to cross-tab storage changes for this key; returns an unsubscribe callback. */
  readonly subscribeExternalChange: (listener: () => void) => () => void;
};

type StorageLike = Pick<Storage, "getItem" | "removeItem" | "setItem">;

type WebStorageAccountStoreOptions = {
  readonly storageKey: string;
  readonly storage?: StorageLike;
};

const defaultStorage = (): StorageLike | undefined => {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
};

const readStored = (
  storage: StorageLike | undefined,
  key: string,
): EjudgeAccountSnapshot | undefined => {
  if (storage === undefined) {
    return undefined;
  }
  try {
    const raw = storage.getItem(key);
    if (raw === null) {
      return undefined;
    }
    const parsed = storedAccountSchema.safeParse(JSON.parse(raw));
    if (parsed.success) {
      return parsed.data;
    }
    storage.removeItem(key);
    return undefined;
  } catch {
    return undefined;
  }
};

const writeStored = (
  storage: StorageLike | undefined,
  key: string,
  snapshot: EjudgeAccountSnapshot,
): void => {
  if (storage === undefined) {
    return;
  }
  try {
    storage.setItem(key, JSON.stringify(snapshot));
  } catch {
    // Ignore quota or private-mode errors; the in-memory session still works.
  }
};

const removeStored = (storage: StorageLike | undefined, key: string): void => {
  if (storage === undefined) {
    return;
  }
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage unavailability.
  }
};

const isSameInstance = (left: InstanceRef, right: InstanceRef): boolean =>
  left.origin === right.origin && left.entryPath === right.entryPath;

const isSamePair = (
  left: EjudgeAccountSnapshot["pair"],
  right: EjudgeAccountSnapshot["pair"],
): boolean => left.SID === right.SID && left.EJSID === right.EJSID;

const subscribeKeyChanges = (storageKey: string, onExternal: () => void): (() => void) => {
  if (typeof globalThis.addEventListener !== "function") {
    return () => undefined;
  }
  const onStorage = (event: StorageEvent): void => {
    if (event.key !== null && event.key !== storageKey) {
      return;
    }
    onExternal();
  };
  globalThis.addEventListener("storage", onStorage);
  return () => {
    globalThis.removeEventListener("storage", onStorage);
  };
};

/**
Persists one eJudge account session in Web Storage (default `localStorage`), validates
hex `SID`/`EJSID` pairs on read, stages snapshots until the app accepts them, and notifies
listeners when another browser tab updates or clears the stored account.
*/
export const createWebStorageAccountStore = ({
  storageKey,
  storage = defaultStorage(),
}: WebStorageAccountStoreOptions): WebStorageAccountStore => {
  const staged = new WeakMap<
    UserIdentity,
    { readonly snapshot: EjudgeAccountSnapshot; readonly version: number | undefined }
  >();
  let externalVersion = 0;

  return {
    captureVersion: () => externalVersion,
    load: (instance) => {
      const saved = readStored(storage, storageKey);
      return saved !== undefined && isSameInstance(saved.instance, instance) ? saved : undefined;
    },
    stage: (snapshot, version) => {
      staged.set(snapshot.user, { snapshot, version });
    },
    accept: (user) => {
      const pending = staged.get(user);
      if (pending === undefined) {
        return;
      }
      staged.delete(user);
      if (pending.version !== undefined && pending.version !== externalVersion) {
        return;
      }
      const current = readStored(storage, storageKey);
      if (current === undefined || !isSamePair(current.pair, pending.snapshot.pair)) {
        writeStored(storage, storageKey, pending.snapshot);
      }
    },
    forget: (snapshot) => {
      const saved = readStored(storage, storageKey);
      if (
        saved !== undefined &&
        isSameInstance(saved.instance, snapshot.instance) &&
        saved.user.id === snapshot.user.id &&
        saved.user.login === snapshot.user.login &&
        isSamePair(saved.pair, snapshot.pair)
      ) {
        removeStored(storage, storageKey);
      }
    },
    clear: () => {
      removeStored(storage, storageKey);
    },
    subscribeExternalChange: (listener) =>
      subscribeKeyChanges(storageKey, () => {
        externalVersion += 1;
        listener();
      }),
  };
};
