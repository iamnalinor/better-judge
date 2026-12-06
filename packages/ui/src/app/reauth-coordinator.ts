import type {
  ContestProvider,
  ContestRef,
  ContestSession,
  Credentials,
} from "@better-judge/contract";

import {
  createAbortError,
  createModalChannel,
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

export const createReauthCoordinator = (options: ReauthCoordinatorOptions): ReauthCoordinator => {
  const flights = new Map<string, FlightEntry>();
  const modal = createModalChannel(options.provider);
  const handler = options.onSessionExpired ?? modal.open;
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
