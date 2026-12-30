import type { QueryClient } from "@tanstack/react-query";

const MAX_READS = 6;

type Queue = { readonly running: Set<symbol>; readonly waiting: Set<() => void> };

const queues = new WeakMap<QueryClient, Map<string, Queue>>();

const queueOf = (client: QueryClient, key: readonly string[]): Queue => {
  const byKey = queues.get(client) ?? new Map<string, Queue>();
  queues.set(client, byKey);
  const id = JSON.stringify(key);
  const queue = byKey.get(id) ?? { running: new Set(), waiting: new Set() };
  byKey.set(id, queue);
  return queue;
};

/** `take` occupies the place at once, before any other read can. */
const waitForTurn = async (
  waiting: Set<() => void>,
  signal: AbortSignal,
  take: () => void,
): Promise<void> => {
  const { promise, reject, resolve } = Promise.withResolvers<undefined>();
  const start = () => {
    waiting.delete(start);
    take();
    resolve(undefined);
  };
  const stop = () => {
    // A read whose turn has just come goes on and frees its place at the end.
    if (waiting.delete(start)) {
      reject(signal.reason);
    }
  };
  waiting.add(start);
  signal.addEventListener("abort", stop, { once: true });
  try {
    await promise;
  } finally {
    signal.removeEventListener("abort", stop);
  }
};

const releaseEmpty = (client: QueryClient, id: string, queue: Queue): void => {
  if (queue.running.size === 0 && queue.waiting.size === 0) {
    queues.get(client)?.delete(id);
  }
};

/** Limits simultaneous reads of one participant's messages, however the list changes meanwhile. */
export const readInTurn = async <T>(
  { client, key }: { readonly client: QueryClient; readonly key: readonly string[] },
  signal: AbortSignal,
  read: () => Promise<T>,
): Promise<T> => {
  signal.throwIfAborted();
  const id = JSON.stringify(key);
  const queue = queueOf(client, key);
  const turn = Symbol();
  try {
    if (queue.running.size >= MAX_READS) {
      await waitForTurn(queue.waiting, signal, () => queue.running.add(turn));
    }
    queue.running.add(turn);
    signal.throwIfAborted();
    return await read();
  } finally {
    if (queue.running.delete(turn)) {
      const [next] = queue.waiting;
      next?.();
      releaseEmpty(client, id, queue);
    }
  }
};
