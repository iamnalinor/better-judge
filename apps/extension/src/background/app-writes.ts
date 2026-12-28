import { ACCOUNT_KEY_PREFIX, APP_PREFIX } from "../domain/app-keys.ts";
import { isRecord } from "../domain/messages.ts";
import { type StorageFailure, writeFailure } from "../storage/storage-failures.ts";

type Local = {
  readonly get: (key: string) => Promise<Readonly<Record<string, unknown>>>;
  readonly set: (items: Record<string, unknown>) => Promise<void>;
  readonly remove: (key: string) => Promise<void>;
};

/** The stored value a conditional write expects. `null` means no value. */
export type Expected = { readonly value: null | string };

const QUESTION_PREFIX = `${APP_PREFIX}bj:question:`;

/** Another document may be sending this question. Only a write that knows its mark may replace it. */
const isBeingSent = (value: unknown): boolean => {
  if (typeof value !== "string") {
    return false;
  }
  try {
    const draft: unknown = JSON.parse(value);
    return isRecord(draft) && "unresolved" in draft;
  } catch {
    return false;
  }
};

/** The background owns outstanding work, including when a popup removes the originating frame.
Only adjacent pending edits by the same document may share a result. A conditional write reads and
changes the value within one turn of the queue, so documents with different copies cannot both win. */
export const createAppWrites = (
  local: Local,
  report: (id: string, failure?: StorageFailure) => void,
) => {
  type Batch = {
    readonly writer: string;
    value: null | string;
    readonly expected: Expected | undefined;
    readonly done: PromiseWithResolvers<boolean>;
  };

  const waiting = new Map<string, Batch[]>();

  /** Tells whether the stored value allowed the write. */
  const hasWritten = async (key: string, { expected, value }: Batch): Promise<boolean> => {
    if (expected !== undefined || key.startsWith(QUESTION_PREFIX)) {
      const stored = await local.get(key);
      const saved = stored[key] ?? null;
      if (expected === undefined ? isBeingSent(saved) : saved !== expected.value) {
        return false;
      }
    }
    await (value === null ? local.remove(key) : local.set({ [key]: value }));
    return true;
  };

  const drain = async (key: string, first: Batch, queue: Batch[]): Promise<void> => {
    waiting.set(key, queue);
    let batch: Batch | undefined = first;
    while (batch !== undefined) {
      const { done, writer } = batch;
      const id = JSON.stringify([writer, key]);
      try {
        const isWritten = await hasWritten(key, batch);
        if (isWritten) {
          report(id);
        }
        done.resolve(isWritten);
      } catch (error) {
        report(id, writeFailure(key, batch.value, error));
        done.reject(error);
      }
      batch = queue.shift();
    }
    waiting.delete(key);
  };

  return async (
    name: string,
    value: null | string,
    { expected, writer }: { readonly expected?: Expected | undefined; readonly writer: string },
  ): Promise<boolean> => {
    if (name.startsWith(ACCOUNT_KEY_PREFIX)) {
      throw new Error("Use the protected account store");
    }
    const key = APP_PREFIX + name;
    const queue = waiting.get(key);
    const pending = queue?.at(-1);
    if (expected === undefined && pending?.writer === writer && pending.expected === undefined) {
      pending.value = value;
      return await pending.done.promise;
    }
    const batch = { writer, value, expected, done: Promise.withResolvers<boolean>() };
    if (queue === undefined) {
      void drain(key, batch, []);
    } else {
      queue.push(batch);
    }
    return await batch.done.promise;
  };
};
