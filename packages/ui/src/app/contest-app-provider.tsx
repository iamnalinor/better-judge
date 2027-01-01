import {
  QueryClientProvider,
  useMutation,
  type UseMutationOptions,
  type UseMutationResult,
} from "@tanstack/react-query";
import {
  type JSX,
  type ReactNode,
  useContext,
  useEffect,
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

import { type Messages, useMessages } from "../i18n/messages.ts";
import { ReauthModal } from "../kit/overlays/reauth-modal.tsx";
import { Toaster } from "../kit/overlays/toast.tsx";
import {
  ContestAppContext,
  type ContestContextValue,
  useContestApp,
  useContestContext,
} from "./contest-app-context.ts";
import { NO_RETRY_MUTATION_OPTIONS } from "./query-keys.ts";
import { localizeDiagnostic, loginErrorMessage } from "./safe-error.ts";

export { useContestApp, useToasts } from "./contest-app-context.ts";

export type ContestAppProviderProps = {
  readonly app: ContestApp;
  readonly router: RouterAdapter;
  readonly children: ReactNode;
  /** Optional host document.title formatter (for example `(t) => \`\${t} — Конспекты\``). */
  readonly formatTitle?: (title: string) => string;
  /** Set true if the host mounts `<Toaster />` manually elsewhere. */
  readonly disableToaster?: boolean;
};

const reauthErrorMessage = (m: Messages, prompt: null | ReauthPromptState): string | undefined => {
  if (prompt?.sessionMismatch === true) {
    return m.wrongSession;
  }
  const error = prompt?.error;
  const message = loginErrorMessage(error, m);
  if (error === undefined || error.diagnostic === error.kind) {
    return message;
  }
  const diagnostic = localizeDiagnostic(error.diagnostic, m);
  return message === undefined ? diagnostic : `${message}: ${diagnostic}`;
};

const DefaultReauthModal = (): JSX.Element => {
  const m = useMessages();
  const app = useContestApp();
  const prompt = useReauthPrompt();
  const error = reauthErrorMessage(m, prompt);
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
  disableToaster = false,
  formatTitle,
  router,
}: ContestAppProviderProps): JSX.Element => {
  const value = useMemo<ContestContextValue>(
    () => ({ app, router, ...(formatTitle !== undefined && { formatTitle }) }),
    [app, formatTitle, router],
  );
  return (
    <QueryClientProvider client={app.queryClient}>
      <ContestAppContext value={value}>
        {children}
        <DefaultReauthModal />
        {!disableToaster && <Toaster />}
      </ContestAppContext>
    </QueryClientProvider>
  );
};

export const useRouterAdapter = (): RouterAdapter => useContestContext().router;

export const useTitleFormatter = (): ((title: string) => string) | undefined =>
  useContext(ContestAppContext)?.formatTitle;

/** Sets `document.title` using the host's `formatTitle` callback, or `<title> · Better Judge`. */
export const useDocumentTitle = (title: string | undefined): void => {
  const formatTitle = useTitleFormatter();
  useEffect(() => {
    if (title === undefined || title === "") {
      return;
    }
    document.title = formatTitle === undefined ? `${title} · Better Judge` : formatTitle(title);
  }, [formatTitle, title]);
};

/** Reads the active session on demand from the store closure; React tracks only a numeric version. */
export const useSession = (contestRef: ContestRef | undefined): ContestSession | undefined => {
  const app = useContestApp();
  useSyncExternalStore(
    app.subscribeSessions,
    () => (contestRef === undefined ? 0 : app.getSessionVersion(contestRef)),
    () => 0,
  );
  return contestRef === undefined ? undefined : app.getSession(contestRef);
};

export const useSessionUser = (contestRef: ContestRef | undefined): undefined | UserIdentity => {
  const app = useContestApp();
  return useSyncExternalStore(
    app.subscribeSessions,
    () => (contestRef === undefined ? undefined : app.getSessionUser(contestRef)),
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

export const useCapabilities = (contestRef: ContestRef | undefined): Capabilities | undefined => {
  const app = useContestApp();
  return useSyncExternalStore(
    app.subscribeSessions,
    () => (contestRef === undefined ? undefined : app.getCapabilities(contestRef)),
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
