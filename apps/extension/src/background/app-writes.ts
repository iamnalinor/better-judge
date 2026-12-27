import { APP_PREFIX } from "../domain/app-keys.ts";
import { diagnostic } from "../domain/diagnostic.ts";

type Local = {
  readonly set: (items: Record<string, unknown>) => Promise<void>;
  readonly remove: (key: string) => Promise<void>;
};

/** The background owns outstanding work, including when a popup removes the originating frame.
Only adjacent pending edits by the same document may share a result. */
export const createAppWrites = (local: Local, report: (error: unknown) => void) => {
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
      const { value, done } = batch;
      try {
        await (value === null ? local.remove(key) : local.set({ [key]: value }));
        done.resolve(undefined);
      } catch (error) {
        const operation = value === null ? "storage.local.remove" : "storage.local.set";
        const failure = new Error(diagnostic(operation, error));
        report(failure);
        done.reject(failure);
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
