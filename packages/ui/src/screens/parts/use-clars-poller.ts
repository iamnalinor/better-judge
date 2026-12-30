import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { ClarificationList } from "@better-judge/contract";

import { useIsDocumentVisible } from "./use-now.ts";
import { useIsPollerOwner } from "./use-poller-owner.ts";

const notifyChanges = (client: QueryClient, key: string, channel: BroadcastChannel) => {
  const query = client
    .getQueryCache()
    .find<ClarificationList>({ queryKey: JSON.parse(key) as string[], exact: true });
  let previous = query?.state.data;
  return client.getQueryCache().subscribe((event) => {
    if (event.query !== query || event.type !== "updated" || event.action.type !== "success") {
      return;
    }
    const next = query.state.data;
    if (
      previous !== undefined &&
      next !== undefined &&
      (previous.messages !== next.messages || previous.canAsk !== next.canAsk)
    ) {
      channel.postMessage("changed");
    }
    previous = next;
  });
};

type CanRefresh = (state: {
  readonly data: ClarificationList | undefined;
  readonly error: unknown;
  readonly errorUpdatedAt: number;
}) => boolean;

/** One visible window polls. Other windows fetch changes without exchanging message contents. */
export const useIsClarsPoller = (key: null | string, canRefresh: CanRefresh): boolean => {
  const isLocal = useIsPollerOwner(key);
  const isVisible = useIsDocumentVisible();
  const client = useQueryClient();
  const [hasLock, setHasLock] = useState(false);
  const isShared =
    typeof navigator !== "undefined" &&
    "locks" in navigator &&
    typeof BroadcastChannel === "function";
  useEffect(() => {
    if (!isShared || !isLocal || !isVisible || key === null) {
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const channel = new BroadcastChannel(key);
    const refresh = () => {
      const queryKey = JSON.parse(key) as string[];
      const query = client.getQueryCache().find<ClarificationList>({ queryKey, exact: true });
      if (query !== undefined && !canRefresh(query.state)) {
        return;
      }
      void client.invalidateQueries({ queryKey, exact: true }, { cancelRefetch: false });
    };
    channel.addEventListener("message", refresh);
    const release = Promise.withResolvers<undefined>();
    const acquire = async () => {
      try {
        await navigator.locks.request(key, { signal }, async () => {
          if (signal.aborted) {
            return;
          }
          setHasLock(true);
          const off = notifyChanges(client, key, channel);
          await release.promise;
          off();
        });
      } catch {
        // Some embedded pages deny Web Locks. Keep polling locally in that case.
        if (!signal.aborted) {
          setHasLock(true);
        }
      }
    };
    void acquire();
    return () => {
      controller.abort();
      release.resolve(undefined);
      channel.removeEventListener("message", refresh);
      channel.close();
      setHasLock(false);
    };
  }, [canRefresh, client, key, isLocal, isShared, isVisible]);
  return isLocal && isVisible && (!isShared || hasLock);
};
