export type MockClock = {
  readonly now: () => number;
  /** Schedule an asynchronous callback and return its cancellation function. */
  readonly schedule: (callback: () => void, delayMs: number) => () => void;
};

export const systemClock: MockClock = {
  now: Date.now,
  schedule: (callback, delayMs) => {
    const timer = setTimeout(callback, delayMs);
    return () => {
      clearTimeout(timer);
    };
  },
};

const abortError = (): DOMException => new DOMException("The operation was aborted", "AbortError");

export const checkAbort = (signal?: AbortSignal): void => {
  if (signal?.aborted === true) {
    throw abortError();
  }
};

export const wait = async (
  clock: MockClock,
  delayMs: number,
  signal?: AbortSignal,
): Promise<void> => {
  checkAbort(signal);
  if (delayMs <= 0) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const onAbort = (): void => {
      cancel();
      signal?.removeEventListener("abort", onAbort);
      reject(abortError());
    };
    const cancel = clock.schedule(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted === true) {
      onAbort();
    }
  });
};
