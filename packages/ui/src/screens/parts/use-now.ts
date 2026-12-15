import { useEffect, useState, useSyncExternalStore } from "react";

const subscribeVisibility = (listener: () => void): (() => void) => {
  if (typeof document === "undefined") {
    return () => undefined;
  }
  document.addEventListener("visibilitychange", listener);
  return () => {
    document.removeEventListener("visibilitychange", listener);
  };
};

const isDocumentVisible = (): boolean => typeof document === "undefined" || !document.hidden;

/** Subscribes to page visibility so background tabs pause timers and polling. */
export const useIsDocumentVisible = (): boolean =>
  useSyncExternalStore(subscribeVisibility, isDocumentVisible, () => true);

/** Ticking wall clock paused when disabled or when the tab is hidden. */
export const useNow = (isActive: boolean, intervalMs: number): number => {
  const isVisible = useIsDocumentVisible();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!isActive || !isVisible) {
      return;
    }
    const refresh = (): void => {
      setNow(Date.now());
    };
    const initialRefresh = globalThis.setTimeout(refresh, 0);
    const timer = globalThis.setInterval(refresh, intervalMs);
    return () => {
      globalThis.clearTimeout(initialRefresh);
      globalThis.clearInterval(timer);
    };
  }, [intervalMs, isActive, isVisible]);

  return now;
};
