import { useMemo, useSyncExternalStore } from "react";

const noop = (): void => undefined;

const mediaStore = (query: string, fallback: boolean) => {
  const media = typeof matchMedia === "function" ? matchMedia(query) : undefined;
  return {
    subscribe: (notify: () => void) => {
      media?.addEventListener("change", notify);
      return () => media?.removeEventListener("change", notify);
    },
    snapshot: () => media?.matches ?? fallback,
    server: () => fallback,
  };
};

export const useWorkspaceMedia = (query: string, fallback: boolean): boolean => {
  const store = useMemo(() => mediaStore(query, fallback), [query, fallback]);
  return useSyncExternalStore(store.subscribe, store.snapshot, store.server);
};

const subscribe = () => noop;
export const useClientLayout = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
