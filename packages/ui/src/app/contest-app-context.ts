import { type Context, createContext, useContext, useSyncExternalStore } from "react";

import type { RouterAdapter } from "../router/router-adapter.ts";
import type { ContestApp } from "./create-contest-app.ts";
import type { ToastItem } from "./toast-store.ts";

export type ContestContextValue = {
  readonly app: ContestApp;
  readonly router: RouterAdapter;
  readonly formatTitle?: (title: string) => string;
};

export const ContestAppContext: Context<ContestContextValue | null> =
  createContext<ContestContextValue | null>(null);

export const useContestContext = (): ContestContextValue => {
  const value = useContext(ContestAppContext);
  if (value === null) {
    throw new Error("useContestApp must be used inside <ContestAppProvider>");
  }
  return value;
};

export const useContestApp = (): ContestApp => useContestContext().app;

/** Internal helper allowing standalone kit components to degrade gracefully to <a> outside ContestAppProvider. */
export const useOptionalRouterAdapter = (): null | RouterAdapter =>
  useContext(ContestAppContext)?.router ?? null;

export const useToasts = (): readonly ToastItem[] => {
  const app = useContestApp();
  return useSyncExternalStore(app.toasts.subscribe, app.toasts.getSnapshot, () => []);
};
