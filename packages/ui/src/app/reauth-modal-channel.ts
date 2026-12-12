import {
  type ContestProvider,
  type ContestRef,
  type ContestSession,
  type Credentials,
  type CredentialStore,
  isProviderError,
  type Logger,
  noopLogger,
  type ProviderError,
  providerError,
  type UserIdentity,
} from "@better-judge/contract";

import { createListenerHub } from "./listeners.ts";
import { persistCredentials } from "./persist-credentials.ts";
import { projectProviderError, type SafeProviderError } from "./safe-error.ts";
import { isSameContestRef } from "./session-registry.ts";

export type SessionExpiredContext = {
  readonly ref: ContestRef;
  readonly user?: UserIdentity;
  readonly sessionVersion?: number;
  readonly error: ProviderError;
};

export type OnSessionExpired = (
  context: SessionExpiredContext,
  signal?: AbortSignal,
) => Promise<ContestSession>;

export type ReauthPromptState = {
  readonly id: number;
  readonly ref: ContestRef;
  readonly user?: UserIdentity;
  readonly error: SafeProviderError;
  readonly busy: boolean;
  readonly sessionMismatch?: boolean;
};

export type ModalChannel = {
  readonly getPrompt: () => null | ReauthPromptState;
  readonly subscribe: (listener: () => void) => () => void;
  readonly open: OnSessionExpired;
  readonly submit: (credentials: Credentials) => Promise<void>;
  readonly cancel: () => void;
  readonly dispose: () => void;
};

type PendingModal = SessionExpiredContext & {
  readonly signal?: AbortSignal;
  readonly resolve: (session: ContestSession) => void;
  readonly reject: (reason: Error) => void;
};

type ModalStore = {
  readonly getPrompt: () => null | ReauthPromptState;
  readonly setPrompt: (next: null | ReauthPromptState) => void;
  readonly getPending: () => null | PendingModal;
  readonly setPending: (next: null | PendingModal) => void;
  readonly rejectPending: (reason: Error) => void;
  readonly subscribe: (listener: () => void) => () => void;
  readonly clearListeners: () => void;
};

export const createAbortError = (signal: AbortSignal): Error =>
  signal.reason instanceof Error
    ? signal.reason
    : new DOMException("Re-authentication aborted", "AbortError");

const createModalStore = (): ModalStore => {
  const hub = createListenerHub();
  let prompt: null | ReauthPromptState = null;
  let pending: null | PendingModal = null;

  const setPrompt = (next: null | ReauthPromptState): void => {
    prompt = next;
    hub.emit();
  };

  return {
    getPrompt: () => prompt,
    setPrompt,
    getPending: () => pending,
    setPending: (next) => {
      pending = next;
    },
    rejectPending: (reason) => {
      const active = pending;
      pending = null;
      setPrompt(null);
      active?.reject(reason);
    },
    subscribe: hub.subscribe,
    clearListeners: hub.clear,
  };
};

const cancelActivePending = (store: ModalStore): void => {
  const active = store.getPending();
  if (active !== null) {
    store.rejectPending(active.error);
  }
};

/** Query state retains this rejection, so omit provider diagnostics and the original cause. */
const safeLoginFailure = (error: unknown): ProviderError => {
  if (!isProviderError(error)) {
    return providerError({ kind: "protocol", retryable: false }, undefined);
  }
  if (error.kind === "submitOutcomeUnknown") {
    return providerError({ kind: error.kind, retryable: false }, undefined);
  }
  return providerError({ kind: error.kind, retryable: error.retryable }, undefined);
};

const handleLoginFailure = (
  store: ModalStore,
  attempt: { readonly pending: PendingModal; readonly prompt: ReauthPromptState },
  error: unknown,
): void => {
  if (store.getPending() !== attempt.pending) {
    return;
  }
  if (
    isProviderError(error) &&
    (error.kind === "invalidCredentials" ||
      (error.kind === "forbidden" && (error.userMessage?.trim() ?? "") !== ""))
  ) {
    store.setPrompt({
      ...attempt.prompt,
      busy: false,
      error: { ...projectProviderError(safeLoginFailure(error)), ...(error.userMessage && {userMessage:error.userMessage}) },
      sessionMismatch: false,
    });
    return;
  }
  store.rejectPending(safeLoginFailure(error));
};

type SubmitDeps = ModalChannelOptions & {
  readonly logger: Logger;
  readonly provider: ContestProvider;
  readonly store: ModalStore;
};

export type ModalChannelOptions = {
  /** The host's password manager; an accepted session may offer its typed password. */
  readonly credentials?: CredentialStore;
  readonly logger?: Logger;
  /** Commits a matching session to the app while its original request is still current. */
  readonly acceptModalSession?: (
    context: SessionExpiredContext,
    session: ContestSession,
  ) => boolean;
};

const discardSession = async (session: ContestSession, logger: Logger): Promise<void> => {
  try {
    await session.logout();
  } catch {
    logger.warn("Discarding an unused re-authentication session failed", {
      contestId: session.ref.contestId,
    });
  }
};

type ModalAttempt = {
  readonly pending: PendingModal;
  readonly prompt: ReauthPromptState;
};

const isMatchingSession = (active: PendingModal, session: ContestSession): boolean =>
  isSameContestRef(active.ref, session.ref) &&
  (active.user === undefined || active.user.id === session.user.id);

const finishLogin = async (
  { credentials, logger, store }: SubmitDeps,
  pending: PendingModal,
  login: { readonly session: ContestSession; readonly password: string },
): Promise<void> => {
  store.setPending(null);
  pending.resolve(login.session);
  store.setPrompt(null);
  if (pending.signal?.aborted !== true) {
    await persistCredentials({
      credentials,
      logger,
      login: login.session.user.login,
      password: login.password,
      ref: pending.ref,
    });
  }
};

const completeLogin = async (
  deps: SubmitDeps,
  { pending, prompt }: ModalAttempt,
  login: { readonly session: ContestSession; readonly password: string },
): Promise<void> => {
  const { acceptModalSession, logger, store } = deps;
  const { session } = login;
  const isMatching = store.getPending() === pending && isMatchingSession(pending, session);
  if (isMatching && acceptModalSession?.(pending, session) !== false) {
    if (store.getPending() === pending) {
      await finishLogin(deps, pending, login);
    }
    return;
  }
  if (store.getPending() === pending) {
    if (isMatching) {
      store.rejectPending(pending.error);
    } else {
      store.setPrompt({ ...prompt, busy: false, sessionMismatch: true });
    }
  }
  void discardSession(session, logger);
};

/** Signs in by hand and offers the typed password after the app accepts the session. */
const createSubmit =
  (deps: SubmitDeps) =>
  async (credentials: Credentials): Promise<void> => {
    const { provider, store } = deps;
    const pending = store.getPending();
    const prompt = store.getPrompt();
    if (pending === null || prompt === null || prompt.busy) {
      return;
    }
    store.setPrompt({ ...prompt, busy: true, sessionMismatch: false });
    if (store.getPending() !== pending) {
      return;
    }
    const attempt = { pending, prompt };
    try {
      const session = await provider.login(pending.ref, credentials, pending.signal);
      await completeLogin(deps, attempt, { session, password: credentials.password });
    } catch (error) {
      handleLoginFailure(store, attempt, error);
    }
  };

export const createModalChannel = (
  provider: ContestProvider,
  options: ModalChannelOptions = {},
): ModalChannel => {
  const store = createModalStore();
  const logger = options.logger ?? noopLogger;
  let nextPromptId = 0;

  const open: OnSessionExpired = async (context, signal) =>
    await new Promise<ContestSession>((resolve, reject) => {
      if (signal?.aborted === true) {
        reject(createAbortError(signal));
        return;
      }
      cancelActivePending(store);
      const onAbort = (): void => {
        if (store.getPending() === entry) {
          store.rejectPending(signal === undefined ? context.error : createAbortError(signal));
        }
      };
      const entry: PendingModal = {
        ...context,
        ...(signal !== undefined && { signal }),
        resolve: (session) => {
          signal?.removeEventListener("abort", onAbort);
          resolve(session);
        },
        reject: (reason) => {
          signal?.removeEventListener("abort", onAbort);
          reject(reason);
        },
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      store.setPending(entry);
      nextPromptId += 1;
      store.setPrompt({
        id: nextPromptId,
        ref: context.ref,
        error: projectProviderError(context.error),
        busy: false,
        ...(context.user !== undefined && { user: context.user }),
      });
    });

  return {
    getPrompt: store.getPrompt,
    subscribe: store.subscribe,
    open,
    submit: createSubmit({
      ...options,
      logger,
      provider,
      store,
    }),
    cancel: () => {
      cancelActivePending(store);
    },
    dispose: () => {
      cancelActivePending(store);
      store.clearListeners();
    },
  };
};
