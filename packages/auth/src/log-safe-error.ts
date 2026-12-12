import { isProviderError } from "@better-judge/contract";

const BROWSER_REFUSALS = new Set([
  "AbortError",
  "InvalidStateError",
  "NotAllowedError",
  "SecurityError",
]);

/** A fixed diagnostic label that never copies an upstream error message or arbitrary name. */
export const logSafeErrorLabel = (error: unknown): string => {
  if (isProviderError(error)) {
    return error.kind;
  }
  if (error instanceof DOMException && BROWSER_REFUSALS.has(error.name)) {
    return error.name;
  }
  return error instanceof Error ? "Error" : "UnknownError";
};
