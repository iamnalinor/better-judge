import { useEffect, useSyncExternalStore } from "react";

type KatexRender = (
  tex: string,
  options?: {
    readonly displayMode?: boolean;
    readonly strict?: "error" | "ignore" | "warn";
    readonly throwOnError?: boolean;
  },
) => string;

const state: {
  loading: null | Promise<KatexRender>;
  render: KatexRender | null;
} = {
  loading: null,
  render: null,
};
const listeners = new Set<() => void>();

const notify = (): void => {
  for (const listener of listeners) {
    listener();
  }
};

export const getKatexRender = (): KatexRender | null => state.render;

const importKatex = async (): Promise<KatexRender> => {
  try {
    const mod = await import("katex");
    state.render = mod.renderToString;
    notify();
    return state.render;
  } catch (error) {
    state.loading = null;
    throw error;
  }
};

export const loadKatex = async (): Promise<KatexRender> => {
  if (state.render !== null) {
    return state.render;
  }
  state.loading ??= importKatex();
  return await state.loading;
};

const preloadKatex = async (): Promise<void> => {
  try {
    await loadKatex();
  } catch {
    // Keep math as plain text when the optional chunk fails to load; the next mount can retry.
  }
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useKatexRender = (isNeeded: boolean): KatexRender | null => {
  const render = useSyncExternalStore(subscribe, getKatexRender, getKatexRender);
  useEffect(() => {
    if (isNeeded && state.render === null) {
      void preloadKatex();
    }
  }, [isNeeded]);
  return render;
};
