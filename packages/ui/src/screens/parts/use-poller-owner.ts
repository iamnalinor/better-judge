import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState, useSyncExternalStore } from "react";

type Poller = { readonly token: symbol; readonly notify: () => void };
const clients = new WeakMap<QueryClient, Map<string, Set<Poller>>>();

/** One timer per cache entry. The next observer takes over when its predecessor leaves. */
export const useIsPollerOwner = (key: null | string): boolean => {
  const client = useQueryClient();
  const [token] = useState(() => Symbol("poller"));
  const subscribe = useCallback(
    (notify: () => void) => {
      if (key === null) {
        return () => undefined;
      }
      const queues = clients.get(client) ?? new Map<string, Set<Poller>>();
      clients.set(client, queues);
      const queue = queues.get(key) ?? new Set<Poller>();
      queues.set(key, queue);
      const observer = { token, notify };
      queue.add(observer);
      return () => {
        queue.delete(observer);
        if (queue.size === 0) {
          queues.delete(key);
        } else {
          queue.values().next().value?.notify();
        }
      };
    },
    [client, key, token],
  );

  return useSyncExternalStore(
    subscribe,
    () => key !== null && clients.get(client)?.get(key)?.values().next().value?.token === token,
    () => false,
  );
};
