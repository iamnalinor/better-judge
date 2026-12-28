const MAX_TIMER_MS = 2_147_483_647;

export const waitForRetry = async (ms: number, signal: AbortSignal): Promise<void> => {
  signal.throwIfAborted();
  const delay = Math.min(ms, MAX_TIMER_MS);
  await new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(new DOMException("Request cancelled", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, delay);
    signal.addEventListener("abort", abort, { once: true });
  });
  if (ms > delay) {
    await waitForRetry(ms - delay, signal);
  }
};
