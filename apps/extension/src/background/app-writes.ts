import { ACCOUNT_KEY_PREFIX, APP_PREFIX } from "../domain/app-keys.ts";
import { type StorageFailure, writeFailure } from "../storage/storage-failures.ts";

type Local = {
  readonly set: (items: Record<string, unknown>) => Promise<void>;
  readonly remove: (key: string) => Promise<void>;
};

/** The background owns outstanding work, including when a popup removes the originating frame.
Only adjacent pending edits by the same document may share a result. */
export const createAppWrites = (
  local: Local,
  report: (id: string, failure?: StorageFailure) => void,
) => {
  type Batch = {
    readonly writer: string;
    value: null | string;
    readonly done: PromiseWithResolvers<undefined>;
  };

  const waiting = new Map<string, Batch[]>();

  const drain = async (key: string, first: Batch, queue: Batch[]): Promise<void> => {
    waiting.set(key, queue);
    let batch: Batch | undefined = first;
    while (batch !== undefined) {
      const { value, done, writer } = batch;
      const id = JSON.stringify([writer, key]);
      try {
        await (value === null ? local.remove(key) : local.set({ [key]: value }));
        report(id);
        done.resolve(undefined);
      } catch (error) {
        report(id, writeFailure(key, value, error));
        done.reject(error);
      }
      batch = queue.shift();
    }
    waiting.delete(key);
  };

  return async (name: string, value: null | string, writer: string): Promise<void> => {
    if (name.startsWith(ACCOUNT_KEY_PREFIX)) {
      throw new Error("Use the protected account store");
    }
    const key = APP_PREFIX + name;
    const queue = waiting.get(key);
    const pending = queue?.at(-1);
    if (pending?.writer === writer) {
      pending.value = value;
      await pending.done.promise;
      return;
    }
    const batch = { writer, value, done: Promise.withResolvers<undefined>() };
    if (queue === undefined) {
      void drain(key, batch, []);
    } else {
      queue.push(batch);
    }
    await batch.done.promise;
  };
};
