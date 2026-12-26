import {
  isProviderError,
  type ProviderError,
  providerError,
  redactDiagnosticSecrets,
} from "@better-judge/contract";

export type ErrorDescription = {
  /** Safe for logs: a known code or a numeric detail. */
  readonly code: string;
  /** Shown to the user and copied by them. Credentials must already be redacted. */
  readonly detail: string;
};

/** Hosts whose transport keeps diagnostics outside `ProviderError` supply their own description. */
export type DescribeError = (error: unknown) => ErrorDescription;

const BROWSER_MESSAGE = new Set([
  "Failed to fetch",
  "Load failed",
  "NetworkError when attempting to fetch resource.",
]);

const browserCode = (error: unknown): string => {
  if (error instanceof DOMException && error.name === "AbortError") {
    return "AbortError: request aborted";
  }
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return "TimeoutError: request timed out";
  }
  return error instanceof TypeError && BROWSER_MESSAGE.has(error.message)
    ? error.message
    : "No safe diagnostic details available";
};

export const describeTransportError: DescribeError = (error) => {
  // The contract keeps a provider error's message free of request data.
  const code = isProviderError(error) ? error.message : browserCode(error);
  const text = error instanceof Error ? error.message.trim() : "";
  return { code, detail: text === "" ? code : redactDiagnosticSecrets(text) };
};

export type PageFailure = Parameters<typeof providerError>[0];
export type PageRequest = {
  readonly cause: string;
  readonly operation: string;
  readonly url: string;
};

export const hseTransportError = (
  failure: PageFailure,
  { cause, operation, url }: PageRequest,
  { code, detail }: ErrorDescription,
): ProviderError =>
  providerError(failure, cause, {
    reason: `${code} on ${url} by ${operation}`,
    uiDiagnostic: `${detail} on ${url} by ${operation}`,
    requestDiagnostic: { resource: url, operation },
  });
