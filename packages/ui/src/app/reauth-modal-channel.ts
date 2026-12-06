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
  type UserIdentity,
} from "@better-judge/contract";

import { createListenerHub } from "./listeners.ts";
import { persistCredentials } from "./persist-credentials.ts";
import { projectProviderError, type SafeProviderError } from "./safe-error.ts";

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
};

export type ModalChannel = {
  readonly getPrompt: () => null | ReauthPromptState;
  readonly subscribe: (listener: () => void) => () => void;
  readonly open: OnSessionExpired;
  readonly submit: (credentials: Credentials) => Promise<void>;
  readonly cancel: () => void;
  readonly dispose: () => void;
};

type PendingModal = {
  readonly ref: ContestRef;
  readonly error: ProviderError;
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

const handleLoginFailure = (
  store: ModalStore,
  attempt: { readonly pending: PendingModal; readonly prompt: ReauthPromptState },
  error: unknown,
): void => {
  if (store.getPending() !== attempt.pending) {
    return;
  }
  if (isProviderError(error) && error.kind === "invalidCredentials") {
    store.setPrompt({ ...attempt.prompt, busy: false, error: projectProviderError(error) });
    return;
  }
  store.rejectPending(error instanceof Error ? error : attempt.pending.error);
};

type SubmitDeps = {
  /** The host's password manager, when the host has one. */
  readonly credentials: CredentialStore | undefined;
  readonly logger: Logger;
  readonly provider: ContestProvider;
  readonly store: ModalStore;
};

export type ModalChannelOptions = {
  /** The host's password manager; a password typed into the dialog is offered to it once the judge accepted it. */
  readonly credentials?: CredentialStore;
  readonly logger?: Logger;
};

/** Signs the user in by hand. The typed password is offered to the password manager only after the judge accepted it. */
const createSubmit =
  ({ credentials: passwordManager, logger, provider, store }: SubmitDeps) =>
  async (credentials: Credentials): Promise<void> => {
    const active = store.getPending();
    const current = store.getPrompt();
    if (active === null || current === null || current.busy) {
      return;
    }
    store.setPrompt({ ...current, busy: true });
    try {
      const session = await provider.login(active.ref, credentials, active.signal);
      if (store.getPending() !== active) {
        return;
      }
      store.setPending(null);
      store.setPrompt(null);
      active.resolve(session);
      await persistCredentials({
        credentials: passwordManager,
        logger,
        login: session.user.login,
        password: credentials.password,
        ref: active.ref,
      });
    } catch (error) {
      handleLoginFailure(store, { pending: active, prompt: current }, error);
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
        ref: context.ref,
        error: context.error,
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
      credentials: options.credentials,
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
