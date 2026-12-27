import { APP_PREFIX } from "../domain/app-keys.ts";
import { diagnostic } from "../domain/diagnostic.ts";

type Local = {
  readonly set: (items: Record<string, unknown>) => Promise<void>;
  readonly remove: (key: string) => Promise<void>;
};

/** The background owns outstanding work, including when a popup removes the originating frame.
Keep just one pending batch per key. All callers of that batch receive its actual result. */
export const createAppWrites = (local: Local, report: (error: unknown) => void) => {
  type Batch = {
    value: null | string;
    readonly done: PromiseWithResolvers<undefined>;
  };

  const active = new Set<string>();
  const waiting = new Map<string, Batch>();

  const drain = async (key: string, first: Batch): Promise<void> => {
    active.add(key);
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
      batch = waiting.get(key);
      waiting.delete(key);
    }
    active.delete(key);
  };

  return async (name: string, value: null | string): Promise<void> => {
    const key = APP_PREFIX + name;
    const pending = waiting.get(key);
    if (pending !== undefined) {
      pending.value = value;
      await pending.done.promise;
      return;
    }
    const batch = { value, done: Promise.withResolvers<undefined>() };
    if (active.has(key)) {
      waiting.set(key, batch);
    } else {
      void drain(key, batch);
    }
    await batch.done.promise;
  };
};
