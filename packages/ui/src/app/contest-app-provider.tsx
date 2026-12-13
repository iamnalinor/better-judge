import {
  QueryClientProvider,
  useMutation,
  type UseMutationOptions,
  type UseMutationResult,
} from "@tanstack/react-query";
import {
  createContext,
  type JSX,
  type ReactNode,
  useContext,
  useMemo,
  useSyncExternalStore,
} from "react";

import type {
  Capabilities,
  ContestRef,
  ContestSession,
  UserIdentity,
} from "@better-judge/contract";

import type { RouterAdapter } from "../router/router-adapter.ts";
import type { ConnectionState } from "./connection-monitor.ts";
import type { ContestApp } from "./create-contest-app.ts";
import type { ReauthPromptState } from "./reauth-coordinator.ts";
import type { ToastItem } from "./toast-store.ts";

import { ReauthModal } from "../kit/overlays/reauth-modal.tsx";
import { NO_RETRY_MUTATION_OPTIONS } from "./query-keys.ts";
import { loginErrorMessage } from "./safe-error.ts";

type ContestContextValue = {
  readonly app: ContestApp;
  readonly router: RouterAdapter;
};

const ContestAppContext = createContext<ContestContextValue | null>(null);

const useContestContext = (): ContestContextValue => {
  const value = useContext(ContestAppContext);
  if (value === null) {
    throw new Error("useContestApp must be used inside <ContestAppProvider>");
  }
  return value;
};

export type ContestAppProviderProps = {
  readonly app: ContestApp;
  readonly router: RouterAdapter;
  readonly children: ReactNode;
};

const reauthErrorMessage = (prompt: null | ReauthPromptState): string | undefined => {
  if (prompt?.sessionMismatch === true) {
    return "Судья вернул сессию другого аккаунта или соревнования. Войдите в исходный аккаунт.";
  }
  const error = prompt?.error;
  const message = loginErrorMessage(error);
  if (error === undefined || error.diagnostic === error.kind) {
    return message;
  }
  return message === undefined ? error.diagnostic : `${message}: ${error.diagnostic}`;
};

const DefaultReauthModal = (): JSX.Element => {
  const app = useContestApp();
  const prompt = useReauthPrompt();
  const error = reauthErrorMessage(prompt);
  return (
    <ReauthModal
      busy={prompt?.busy ?? false}
      key={prompt?.id ?? "closed"}
      onClose={app.reauth.cancel}
      onSubmit={(credentials) => {
        void app.reauth.submit(credentials);
      }}
      open={prompt !== null}
      {...(prompt?.user !== undefined && { initialLogin: prompt.user.login })}
      {...(error !== undefined && { error })}
    />
  );
};

/** Provides the external ContestApp store and host RouterAdapter without storing sessions in React state. */
export const ContestAppProvider = ({
  app,
  children,
  router,
}: ContestAppProviderProps): JSX.Element => {
  const value = useMemo<ContestContextValue>(() => ({ app, router }), [app, router]);
  return (
    <QueryClientProvider client={app.queryClient}>
      <ContestAppContext value={value}>
        {children}
        <DefaultReauthModal />
      </ContestAppContext>
    </QueryClientProvider>
  );
};

export const useContestApp = (): ContestApp => useContestContext().app;

export const useRouterAdapter = (): RouterAdapter => useContestContext().router;

/** Internal helper allowing standalone kit components to degrade gracefully to <a> outside ContestAppProvider. */
export const useOptionalRouterAdapter = (): null | RouterAdapter =>
  useContext(ContestAppContext)?.router ?? null;

/** Reads the active session on demand from the store closure; React tracks only a numeric version. */
export const useSession = (contestRef: ContestRef): ContestSession | undefined => {
  const app = useContestApp();
  useSyncExternalStore(
    app.subscribeSessions,
    () => app.getSessionVersion(contestRef),
    () => 0,
  );
  return app.getSession(contestRef);
};

export const useSessionUser = (contestRef: ContestRef): undefined | UserIdentity => {
  const app = useContestApp();
  return useSyncExternalStore(
    app.subscribeSessions,
    () => app.getSessionUser(contestRef),
    () => undefined,
  );
};

export const useAccountUser = (): undefined | UserIdentity => {
  const app = useContestApp();
  return useSyncExternalStore(
    app.subscribeSessions,
    () => app.account?.getUser(),
    () => undefined,
  );
};

export const useActiveUser = (): undefined | UserIdentity => {
  const app = useContestApp();
  return useSyncExternalStore(app.subscribeSessions, app.getActiveUser, () => undefined);
};

export const useCapabilities = (contestRef: ContestRef): Capabilities | undefined => {
  const app = useContestApp();
  return useSyncExternalStore(
    app.subscribeSessions,
    () => app.getCapabilities(contestRef),
    () => undefined,
  );
};

export const useConnection = (): ConnectionState => {
  const app = useContestApp();
  return useSyncExternalStore(
    app.connection.subscribe,
    app.connection.getSnapshot,
    () => "online" as const,
  );
};

export const useToasts = (): readonly ToastItem[] => {
  const app = useContestApp();
  return useSyncExternalStore(app.toasts.subscribe, app.toasts.getSnapshot, () => []);
};

export const useReauthPrompt = (): null | ReauthPromptState => {
  const app = useContestApp();
  return useSyncExternalStore(app.reauth.subscribe, app.reauth.getPrompt, () => null);
};

/** Wrapper over TanStack useMutation that enforces retry: false regardless of host QueryClient defaults. */
export const useContestMutation = <
  TData = unknown,
  TError = Error,
  TVariables = void,
  TContext = unknown,
>(
  options: Omit<UseMutationOptions<TData, TError, TVariables, TContext>, "retry">,
): UseMutationResult<TData, TError, TVariables, TContext> =>
  useMutation({ ...options, ...NO_RETRY_MUTATION_OPTIONS });
