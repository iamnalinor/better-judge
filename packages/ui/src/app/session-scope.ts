import type { QueryClient } from "@tanstack/react-query";

import type { ContestSession, CredentialStore, Logger } from "@better-judge/contract";

import type { SessionRegistry } from "./session-registry.ts";

import { contestQueryKeys } from "./query-keys.ts";
import { projectErrorForLog } from "./safe-error.ts";

export type ScopeDeps = {
  readonly registry: SessionRegistry;
  readonly logger: Logger;
  readonly queryClient: QueryClient;
};

export const finishLogout = async (
  sessions: readonly ContestSession[],
  deps: { readonly logger: Logger },
  signal?: AbortSignal,
): Promise<void> => {
  for (const session of sessions) {
    try {
      await session.logout(signal);
    } catch (error) {
      deps.logger.warn("Session logout failed", {
        contestId: session.ref.contestId,
        error: projectErrorForLog(error),
      });
    }
  }
};

export const preventSilentLogin = async (
  deps: { readonly credentials?: CredentialStore; readonly logger: Logger },
  signal?: AbortSignal,
): Promise<void> => {
  if (deps.credentials === undefined) {
    return;
  }
  try {
    await deps.credentials.preventSilentAccess(signal);
  } catch (error) {
    deps.logger.warn("Credential preventSilentAccess failed", { error: projectErrorForLog(error) });
  }
};

type SessionScope = {
  readonly removeAll: () => readonly ContestSession[];
  readonly clearQueries: (key: readonly unknown[]) => Promise<void>;
  readonly getGeneration: () => number;
  readonly reset: () => Promise<void>;
};

export const sessionScope = (deps: ScopeDeps, invalidate: () => void): SessionScope => {
  let generation = 0;
  const removeAll = () => {
    generation++;
    const removed = deps.registry.removeAll();
    invalidate();
    return removed;
  };
  const clearQueries = async (key: readonly unknown[]): Promise<void> => {
    await deps.queryClient.cancelQueries({ queryKey: key });
    deps.queryClient.removeQueries({ queryKey: key });
  };
  return {
    removeAll,
    clearQueries,
    getGeneration: () => generation,
    reset: async () => {
      const removed = removeAll();
      void finishLogout(removed, { logger: deps.logger }, AbortSignal.timeout(6000));
      await clearQueries(contestQueryKeys.all);
    },
  };
};
