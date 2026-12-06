import {
  type ContestProvider,
  type ContestRef,
  type ContestSession,
  type Credentials,
  type CredentialStore,
  isProviderError,
  type Logger,
  type ProviderError,
} from "@better-judge/contract";

import {
  createAbortError,
  createModalChannel,
  type ModalChannel,
  type OnSessionExpired,
  type ReauthPromptState,
  type SessionExpiredContext,
} from "./reauth-modal-channel.ts";

export type {
  OnSessionExpired,
  ReauthPromptState,
  SessionExpiredContext,
} from "./reauth-modal-channel.ts";

export type ReauthCoordinatorOptions = {
  readonly provider: ContestProvider;
  readonly onSessionExpired?: OnSessionExpired;
  /** The host's password manager; a password typed into the dialog is offered to it once the judge accepted it. */
  readonly credentials?: CredentialStore;
  readonly logger?: Logger;
};

export type ReauthCoordinator = {
  readonly request: (
    context: SessionExpiredContext,
    signal?: AbortSignal,
  ) => Promise<ContestSession>;
  readonly invalidate: (ref?: ContestRef) => void;
  readonly getPrompt: () => null | ReauthPromptState;
  readonly subscribe: (listener: () => void) => () => void;
  readonly submit: (credentials: Credentials) => Promise<void>;
  readonly cancel: () => void;
  readonly dispose: () => void;
};

type FlightEntry = {
  readonly ref: ContestRef;
  readonly promise: Promise<ContestSession>;
  readonly addWaiter: () => void;
  readonly releaseWaiter: () => void;
  readonly invalidate: () => void;
};

const contestFlightKey = (context: SessionExpiredContext): string =>
  [
    context.ref.instance.origin,
    context.ref.instance.entryPath,
    context.ref.contestId,
    context.user?.id ?? "",
    context.sessionVersion ?? "",
  ].join("\0");

const isMatchingContestRef = (left: ContestRef, right?: ContestRef): boolean =>
  right === undefined ||
  (left.instance.origin === right.instance.origin &&
    left.instance.entryPath === right.instance.entryPath &&
    left.contestId === right.contestId);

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

const observeSettled = (promise: Promise<ContestSession>): void => {
  const ignore = async (): Promise<void> => {
    try {
      await promise;
    } catch {
      // Waiters handle the rejection directly; keep internal promise observed.
    }
  };
  void ignore();
};

const launchFlight = (
  flights: Map<string, FlightEntry>,
  handler: OnSessionExpired,
  request: { readonly key: string; readonly context: SessionExpiredContext },
): FlightEntry => {
  const { context, key } = request;
  const controller = new AbortController();
  const settled = Promise.withResolvers<ContestSession>();
  observeSettled(settled.promise);
  let waiters = 0;

  const entry: FlightEntry = {
    ref: context.ref,
    promise: settled.promise,
    addWaiter: () => {
      waiters += 1;
    },
    releaseWaiter: () => {
      waiters -= 1;
      if (waiters > 0) {
        return;
      }
      if (flights.get(key) === entry) {
        flights.delete(key);
      }
      controller.abort();
    },
    invalidate: () => {
      if (flights.get(key) === entry) {
        flights.delete(key);
      }
      controller.abort(context.error);
      settled.reject(context.error);
    },
  };
  flights.set(key, entry);

  const execute = async (): Promise<void> => {
    try {
      settled.resolve(await handler(context, controller.signal));
    } catch (error) {
      settled.reject(error);
    } finally {
      if (flights.get(key) === entry) {
        flights.delete(key);
      }
    }
  };
  void execute();
  return entry;
};

const rejectedPasswordHint = (failure: ProviderError): ProviderError | undefined => {
  const { cause } = failure;
  return isProviderError(cause) && cause.kind === "invalidCredentials" ? cause : undefined;
};

/** Read afresh each time: the signal may be aborted while an await is pending. */
const isAborted = (signal: AbortSignal | undefined): boolean => signal?.aborted === true;

/**
A silent handler that reports the session still expired hands the request back to the user, so the
dialog opens once for the same event. What the handler learned (a stored password the judge
rejected) is shown in it; a user who dismisses it gets the original expiry, not the silent failure.
*/
const withModalFallback = (modal: ModalChannel, silent: OnSessionExpired): OnSessionExpired => {
  const prompt = async (
    context: SessionExpiredContext,
    signal: AbortSignal | undefined,
    failure: unknown,
  ): Promise<ContestSession> => {
    if (!isProviderError(failure) || failure.kind !== "sessionExpired" || isAborted(signal)) {
      throw failure;
    }
    const rejected = rejectedPasswordHint(failure);
    const shown: SessionExpiredContext =
      rejected === undefined ? context : { ...context, error: rejected };
    try {
      return await modal.open(shown, signal);
    } catch (error) {
      if (error === rejected && !isAborted(signal)) {
        throw context.error;
      }
      throw error;
    }
  };
  return async (context, signal) => {
    try {
      return await silent(context, signal);
    } catch (error) {
      return await prompt(context, signal, error);
    }
  };
};

export const createReauthCoordinator = (options: ReauthCoordinatorOptions): ReauthCoordinator => {
  const flights = new Map<string, FlightEntry>();
  const modal = createModalChannel(options.provider, options);
  const handler =
    options.onSessionExpired === undefined
      ? modal.open
      : withModalFallback(modal, options.onSessionExpired);
  let isDisposed = false;

  const invalidate = (ref?: ContestRef): void => {
    for (const entry of flights.values()) {
      if (isMatchingContestRef(entry.ref, ref)) {
        entry.invalidate();
      }
    }
  };

  return {
    request: async (context, signal) => {
      if (isDisposed) {
        throw context.error;
      }
      if (signal?.aborted === true) {
        throw createAbortError(signal);
      }
      const key = contestFlightKey(context);
      const entry = flights.get(key) ?? launchFlight(flights, handler, { key, context });
      entry.addWaiter();
      return await raceWithSignal(entry, signal);
    },
    invalidate,
    getPrompt: modal.getPrompt,
    subscribe: modal.subscribe,
    submit: modal.submit,
    cancel: modal.cancel,
    dispose: () => {
      if (isDisposed) {
        return;
      }
      isDisposed = true;
      invalidate();
      flights.clear();
      modal.dispose();
    },
  };
};
