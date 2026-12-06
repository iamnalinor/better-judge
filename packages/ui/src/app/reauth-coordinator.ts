import {
  type ContestProvider,
  type ContestRef,
  type ContestSession,
  type Credentials,
  isProviderError,
  type ProviderError,
  type UserIdentity,
} from "@better-judge/contract";

import { createListenerHub } from "./listeners.ts";

export type SessionExpiredContext = {
  readonly ref: ContestRef;
  readonly user?: UserIdentity;
  readonly error: ProviderError;
};

export type OnSessionExpired = (
  context: SessionExpiredContext,
  signal?: AbortSignal,
) => Promise<ContestSession>;

export type ReauthPromptState = {
  readonly ref: ContestRef;
  readonly user?: UserIdentity;
  readonly error: ProviderError;
  readonly busy: boolean;
  readonly failureMessage?: string;
};

export type ReauthCoordinatorOptions = {
  readonly provider: ContestProvider;
  readonly onSessionExpired?: OnSessionExpired;
};

export type ReauthCoordinator = {
  readonly request: (
    context: SessionExpiredContext,
    signal?: AbortSignal,
  ) => Promise<ContestSession>;
  readonly getPrompt: () => null | ReauthPromptState;
  readonly subscribe: (listener: () => void) => () => void;
  readonly submit: (credentials: Credentials) => Promise<void>;
  readonly cancel: () => void;
  readonly dispose: () => void;
};

type FlightEntry = {
  readonly promise: Promise<ContestSession>;
  readonly addWaiter: () => void;
  readonly releaseWaiter: () => void;
  readonly abort: () => void;
};

const contestFlightKey = (ref: ContestRef): string =>
  `${ref.instance.origin}\0${ref.instance.entryPath}\0${ref.contestId}`;

const createAbortError = (signal: AbortSignal): Error =>
  signal.reason instanceof Error
    ? signal.reason
    : new DOMException("Re-authentication aborted", "AbortError");

const formatLoginFailure = (error: unknown): string => {
  if (isProviderError(error)) {
    return error.kind === "invalidCredentials"
      ? "Неверный логин или пароль"
      : `Не удалось войти: ${error.message}`;
  }
  if (error instanceof Error && error.message.length > 0) {
    return `Не удалось войти: ${error.message}`;
  }
  return "Не удалось войти: неизвестная ошибка";
};

const awaitAbort = (
  signal: AbortSignal,
): { readonly promise: Promise<never>; readonly cleanup: () => void } => {
  let onAbort: (() => void) | undefined;
  const promise = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      reject(createAbortError(signal));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
  return {
    promise,
    cleanup: () => {
      if (onAbort !== undefined) {
        signal.removeEventListener("abort", onAbort);
      }
    },
  };
};

const raceWithSignal = async (
  entry: FlightEntry,
  signal?: AbortSignal,
): Promise<ContestSession> => {
  if (signal === undefined) {
    try {
      return await entry.promise;
    } finally {
      entry.releaseWaiter();
    }
  }
  if (signal.aborted) {
    entry.releaseWaiter();
    throw createAbortError(signal);
  }
  const abortRace = awaitAbort(signal);
  try {
    return await Promise.race([entry.promise, abortRace.promise]);
  } finally {
    abortRace.cleanup();
    entry.releaseWaiter();
  }
};

type ModalChannel = {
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

const createModalChannel = (provider: ContestProvider): ModalChannel => {
  const store = createModalStore();

  const open: OnSessionExpired = async (context, signal) =>
    await new Promise<ContestSession>((resolve, reject) => {
      if (store.getPending() !== null) {
        store.rejectPending(context.error);
      }
      const onAbort = (): void => {
        if (store.getPending()?.resolve === resolve) {
          store.rejectPending(signal === undefined ? context.error : createAbortError(signal));
        }
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      store.setPending({
        ref: context.ref,
        error: context.error,
        resolve: (session) => {
          signal?.removeEventListener("abort", onAbort);
          resolve(session);
        },
        reject: (reason) => {
          signal?.removeEventListener("abort", onAbort);
          reject(reason);
        },
      });
      store.setPrompt({
        ref: context.ref,
        error: context.error,
        busy: false,
        ...(context.user !== undefined && { user: context.user }),
      });
    });

  const submit = async (credentials: Credentials): Promise<void> => {
    const active = store.getPending();
    const current = store.getPrompt();
    if (active === null || current === null || current.busy) {
      return;
    }
    store.setPrompt({ ...current, busy: true });
    try {
      const session = await provider.login(active.ref, credentials);
      if (store.getPending() !== active) {
        return;
      }
      store.setPending(null);
      store.setPrompt(null);
      active.resolve(session);
    } catch (error) {
      const latest = store.getPrompt();
      if (latest !== null && store.getPending() === active) {
        store.setPrompt({ ...latest, busy: false, failureMessage: formatLoginFailure(error) });
      }
    }
  };

  return {
    getPrompt: store.getPrompt,
    subscribe: store.subscribe,
    open,
    submit,
    cancel: () => {
      const active = store.getPending();
      if (active !== null) {
        store.rejectPending(active.error);
      }
    },
    dispose: () => {
      const active = store.getPending();
      if (active !== null) {
        store.rejectPending(active.error);
      }
      store.clearListeners();
    },
  };
};

export const createReauthCoordinator = (options: ReauthCoordinatorOptions): ReauthCoordinator => {
  const flights = new Map<string, FlightEntry>();
  const modal = createModalChannel(options.provider);
  const handler = options.onSessionExpired ?? modal.open;
  let isDisposed = false;

  const startFlight = (key: string, context: SessionExpiredContext): FlightEntry => {
    const controller = new AbortController();
    let waiters = 0;
    const run = async (): Promise<ContestSession> => {
      try {
        return await handler(context, controller.signal);
      } finally {
        flights.delete(key);
      }
    };
    const entry: FlightEntry = {
      promise: run(),
      addWaiter: () => {
        waiters += 1;
      },
      releaseWaiter: () => {
        waiters -= 1;
        if (waiters <= 0) {
          controller.abort();
        }
      },
      abort: () => {
        controller.abort();
      },
    };
    flights.set(key, entry);
    return entry;
  };

  return {
    request: async (context, signal) => {
      if (isDisposed) {
        throw context.error;
      }
      const key = contestFlightKey(context.ref);
      const entry = flights.get(key) ?? startFlight(key, context);
      entry.addWaiter();
      return await raceWithSignal(entry, signal);
    },
    getPrompt: modal.getPrompt,
    subscribe: modal.subscribe,
    submit: modal.submit,
    cancel: modal.cancel,
    dispose: () => {
      if (isDisposed) {
        return;
      }
      isDisposed = true;
      for (const entry of flights.values()) {
        entry.abort();
      }
      flights.clear();
      modal.dispose();
    },
  };
};
