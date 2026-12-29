import { readWorkspaceItem } from "../workspace/workspace-storage.ts";

/**
Changes the value that all tabs share. Without `expected` this is an ordinary edit, which may replace
anything but a question that is being sent. The reply is `false` when the shared value does not allow
the change, and an error means that the browser refused it.
*/
type ChangeItem = (
  key: string,
  value: null | string,
  expected?: { readonly value: null | string },
) => Promise<boolean>;

/** A draft that exists only in this tab: the browser refused it or is still writing it. */
type LocalDraft = {
  readonly value: string;
  /** The shared value that this local copy was based on. Never reassigned to a foreign write. */
  readonly base: null | string;
};

const localDrafts = new Map<string, LocalDraft>();
const saving = new Map<string, Promise<void>>();
// The browser only delivers storage events to *other* documents.
const changes = new EventTarget();

const isSending = (value: null | string): boolean => {
  try {
    const draft: unknown = JSON.parse(value ?? "null");
    return typeof draft === "object" && draft !== null && "unresolved" in draft;
  } catch {
    return false;
  }
};

const readShared = (key: string): null | string => {
  try {
    return readWorkspaceItem(key);
  } catch {
    return null;
  }
};

/** A question that another tab is sending comes before the text that only this tab has. */
const visibleDraft = (key: string, shared: null | string): LocalDraft | undefined => {
  const local = localDrafts.get(key);
  return local !== undefined && (isSending(local.value) || !isSending(shared)) ? local : undefined;
};

export const readDraftItem = (key: string): null | string => {
  const shared = readShared(key);
  return visibleDraft(key, shared)?.value ?? shared;
};

const warnBeforeLeaving = (event: BeforeUnloadEvent): void => {
  event.preventDefault();
};

const setLocalDraft = (key: string, draft: LocalDraft | undefined): void => {
  if (draft === undefined) {
    localDrafts.delete(key);
  } else {
    localDrafts.set(key, draft);
  }
  if (localDrafts.size > 0) {
    globalThis.addEventListener("beforeunload", warnBeforeLeaving);
  } else {
    globalThis.removeEventListener("beforeunload", warnBeforeLeaving);
  }
};

const hasChangedHere: (...args: Parameters<ChangeItem>) => boolean = (key, value, expected) => {
  const saved = readShared(key);
  if (expected === undefined ? isSending(saved) : saved !== expected.value) {
    return false;
  }
  if (saved === value) {
    return true;
  }
  if (value === null) {
    localStorage.removeItem(key);
  } else {
    localStorage.setItem(key, value);
  }
  return true;
};

/** The extension keeps a copy of its storage in every document and compares the shared value itself. */
const extensionChange = (): ChangeItem | undefined => {
  try {
    const storage: Storage & { readonly changeItem?: ChangeItem } = localStorage;
    return storage.changeItem;
  } catch {
    return undefined;
  }
};

const webLocks = (): LockManager | undefined =>
  typeof navigator === "undefined" ? undefined : (navigator as Partial<Navigator>).locks;

/** Runs both ordinary edits and conditional updates through one shared lock per key. */
const hasChangedShared = async (
  key: string,
  value: null | string,
  expected?: { readonly value: null | string },
): Promise<boolean> => {
  const change = extensionChange();
  if (change !== undefined) {
    return await change(key, value, expected);
  }
  // Insecure and some embedded pages have no Web Locks. Tabs of one site still see one value.
  const locks = webLocks();
  if (locks === undefined) {
    return hasChangedHere(key, value, expected);
  }
  type LockedResult =
    | { readonly error: unknown; readonly ok: false }
    | { readonly ok: true; readonly value: boolean };
  let locked: LockedResult;
  try {
    locked = await locks.request<LockedResult>(`${key}:write`, () => {
      try {
        return { ok: true, value: hasChangedHere(key, value, expected) };
      } catch (error) {
        return { ok: false, error };
      }
    });
  } catch {
    return hasChangedHere(key, value, expected);
  }
  if (!locked.ok) {
    throw locked.error;
  }
  return locked.value;
};

const notify = (key: string): void => {
  changes.dispatchEvent(new Event(key));
};

export const subscribeToDraft = (key: string, listener: () => void): (() => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) {
      listener();
    }
  };
  globalThis.addEventListener("storage", onStorage);
  changes.addEventListener(key, listener);
  return () => {
    globalThis.removeEventListener("storage", onStorage);
    changes.removeEventListener(key, listener);
  };
};

type EditOutcome = "conflict" | "refused" | "saved";

const editResult = async (key: string, value: string): Promise<EditOutcome> => {
  try {
    return (await hasChangedShared(key, value)) ? "saved" : "conflict";
  } catch {
    return "refused";
  }
};

const editHere = (key: string, value: string): EditOutcome => {
  try {
    return hasChangedHere(key, value) ? "saved" : "conflict";
  } catch {
    return "refused";
  }
};

const queueWrite = (key: string, task: () => Promise<void>): void => {
  const previous = saving.get(key);
  const run = async (): Promise<void> => {
    try {
      await previous;
    } catch {
      // Previous write settled; continue with the next queued edit.
    }
    try {
      await task();
    } finally {
      if (saving.get(key) === next) {
        saving.delete(key);
      }
    }
  };
  const next = run();
  saving.set(key, next);
};

/** Saves what the participant types. Of two tabs that edit one draft, the last edit wins. */
export const editDraftItem = (key: string, value: string): void => {
  const draft: LocalDraft = { value, base: readShared(key) };
  setLocalDraft(key, draft);
  const finish = (outcome: EditOutcome): void => {
    if (localDrafts.get(key) !== draft) {
      return;
    }
    setLocalDraft(key, outcome === "saved" ? undefined : draft);
    notify(key);
  };
  // The extension background serializes and coalesces edits. Hand it the entire input
  // immediately, before a reload can destroy this document and its pending queue.
  const submitted = extensionChange() === undefined ? undefined : editResult(key, value);
  if (submitted === undefined && webLocks() === undefined) {
    finish(editHere(key, value));
    return;
  }
  queueWrite(key, async () => {
    finish(await (submitted ?? editResult(key, value)));
  });
};

type Written = "local" | "shared" | false;

const replaceShared = async (
  key: string,
  expected: { readonly value: null | string },
  value: null | string,
): Promise<Written> => {
  try {
    return (await hasChangedShared(key, value, expected)) && "shared";
  } catch (error) {
    if (value === null) {
      throw error;
    }
    // Without room for the new value, at least no other tab may send the old one.
    return (await hasChangedShared(key, null, expected)) && "local";
  }
};

const unsharedDraft = (written: Written, value: null | string): LocalDraft | undefined =>
  written === "local" && value !== null ? { value, base: null } : undefined;

const hasUpdatedDiverged = (
  key: string,
  draft: LocalDraft,
  next: { readonly value: null | string; readonly requiresShared: boolean },
): boolean => {
  if (next.requiresShared) {
    return false;
  }
  setLocalDraft(key, next.value === null ? undefined : { ...draft, value: next.value });
  notify(key);
  return true;
};

type Update = (current: null | string) => null | string | undefined;
type UpdateOptions = { readonly requiresShared?: boolean };

/** One attempt, or `undefined` when the shared value has changed in the meantime. */
const hasUpdatedOnce = async (
  key: string,
  update: Update,
  requiresShared: boolean,
): Promise<boolean | undefined> => {
  const shared = readShared(key);
  const draft = visibleDraft(key, shared);
  const value = update(draft?.value ?? shared);
  if (value === undefined) {
    return false;
  }
  if (draft !== undefined && shared !== null && draft.base !== shared) {
    return hasUpdatedDiverged(key, draft, { value, requiresShared });
  }
  const written = await replaceShared(key, { value: shared }, value);
  if (written === false) {
    return undefined;
  }
  // What the participant has typed during the write stays.
  if (written === "local" || localDrafts.get(key) === draft) {
    setLocalDraft(key, unsharedDraft(written, value));
  }
  notify(key);
  return true;
};

const MAX_TRIES = 3;

/**
Changes the draft only if nobody else has changed it since `update` saw it. `update` returns
`undefined` when the draft is no longer the one it is about, and `null` to remove it. Throws the error
of the browser when it lets the tab neither save the new value nor remove the old one.
*/
export const didUpdateDraftItem = async (
  key: string,
  update: Update,
  { requiresShared = false }: UpdateOptions = {},
): Promise<boolean> => {
  while (saving.has(key)) {
    await saving.get(key);
  }
  for (let tries = 0; tries < MAX_TRIES; tries++) {
    const isUpdated = await hasUpdatedOnce(key, update, requiresShared);
    if (isUpdated !== undefined) {
      return isUpdated;
    }
  }
  return false;
};
