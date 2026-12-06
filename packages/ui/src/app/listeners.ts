export type ListenerHub = {
  readonly subscribe: (listener: () => void) => () => void;
  readonly emit: () => void;
  readonly clear: () => void;
};

/** Minimal subscription hub backing useSyncExternalStore snapshots. */
export const createListenerHub = (): ListenerHub => {
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit: () => {
      for (const listener of listeners) {
        listener();
      }
    },
    clear: () => {
      listeners.clear();
    },
  };
};
