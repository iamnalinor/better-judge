import { APP_PREFIX } from "../domain/app-keys.ts";
import { isDraftKey, storageFailure, type StorageFailure } from "../storage/storage-failures.ts";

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
        if (!isDraftKey(key)) {
          report(id, storageFailure(key, value === null ? "remove" : "set", error));
        }
        done.reject(error);
      }
      batch = queue.shift();
    }
    waiting.delete(key);
  };

  return async (name: string, value: null | string, writer: string): Promise<void> => {
    const key = APP_PREFIX + name;
    const queue = waiting.get(key);
    const pending = queue?.at(-1);
    if (pending?.writer === writer) {
      pending.value = value;
      await pending.done.promise;
      return;
    }
    const batch = { writer, value, done: Promise.withResolvers<undefined>() };
    if (queue !== undefined) {
      queue.push(batch);
    } else {
      void drain(key, batch, []);
    }
    await batch.done.promise;
  };
};
