import { providerError } from "@better-judge/contract";

// Wall time includes browser scheduling and WASM overhead relative to the judge's CPU clock.
const TIME_ALLOWANCE = 3;
type Budget = { stage: "compile" | "load" } | { stage: "test"; timeMs: number };
export class TestTimeout extends Error {}
export function abortError(): DOMException {
  return new DOMException("Run cancelled", "AbortError");
}

export async function withWatchdog<T>(
  budget: Budget,
  signal: AbortSignal,
  work: (deadline: AbortSignal) => Promise<T>,
): Promise<T> {
  if (signal.aborted) {
    throw abortError();
  }
  const timeoutMs =
    budget.stage === "test"
      ? budget.timeMs * TIME_ALLOWANCE
      : { load: 120_000, compile: 60_000 }[budget.stage];
  const deadline = new AbortController();
  const stopped = Promise.withResolvers<never>();
  const cancel = () => {
    stopped.reject(abortError());
    deadline.abort();
  };
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => {
    stopped.reject(
      budget.stage === "test"
        ? new TestTimeout("Test timed out")
        : providerError({ kind: "timeout", retryable: true }, budget.stage, { timeoutMs }),
    );
    deadline.abort();
  }, timeoutMs);
  try {
    return await Promise.race([stopped.promise, work(deadline.signal)]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}
