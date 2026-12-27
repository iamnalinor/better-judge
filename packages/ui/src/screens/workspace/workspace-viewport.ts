import { useMemo, useSyncExternalStore } from "react";

const noop = (): void => undefined;

const mediaStore = (query: string, isDefault: boolean) => {
  const media = typeof matchMedia === "function" ? matchMedia(query) : undefined;
  return {
    subscribe: (notify: () => void) => {
      media?.addEventListener("change", notify);
      return () => media?.removeEventListener("change", notify);
    },
    snapshot: () => media?.matches ?? isDefault,
    server: () => isDefault,
  };
};

export const useMatchesWorkspaceMedia = (query: string, isDefault: boolean): boolean => {
  const store = useMemo(() => mediaStore(query, isDefault), [query, isDefault]);
  return useSyncExternalStore(store.subscribe, store.snapshot, store.server);
};

const subscribe = () => noop;
export const useIsClientLayout = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
