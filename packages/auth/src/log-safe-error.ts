import { isProviderError } from "@better-judge/contract";

/**
A label that is safe to log. A ProviderError message carries only vetted codes and numbers by
contract; any other error keeps just its class name, because its message may embed request data.
*/
export const logSafeErrorLabel = (error: unknown): string => {
  if (isProviderError(error)) {
    return error.message;
  }
  const className = error instanceof Error ? error.name : "UnknownError";
  return className;
};
