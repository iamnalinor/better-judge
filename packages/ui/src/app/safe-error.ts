import {
  isProviderError,
  type ProviderError,
  type ProviderErrorKind,
} from "@better-judge/contract";

export type SafeProviderError = {
  readonly kind: ProviderErrorKind;
  readonly retryable: boolean;
  readonly message: string;
  readonly detail?: string;
};

export type SafeLogError =
  | SafeProviderError
  | {
      readonly name: string;
      readonly message: string;
    };

const extractProviderDetail = (error: ProviderError): string | undefined => {
  const prefix = `${error.kind} (`;
  if (!error.message.startsWith(prefix) || !error.message.endsWith(")")) {
    return undefined;
  }
  const detail = error.message.slice(prefix.length, -1);
  return detail.length > 0 ? detail : undefined;
};

/** Projects a ProviderError into a plain object with only display-safe fields (no cause or stack). */
export const projectProviderError = (error: ProviderError): SafeProviderError => {
  const detail = extractProviderDetail(error);
  return {
    kind: error.kind,
    retryable: error.retryable,
    message: error.message,
    ...(detail !== undefined && { detail }),
  };
};

/** Projects an unknown error into a log-safe plain object without cause, stack, or raw payloads. */
export const projectErrorForLog = (error: unknown): SafeLogError => {
  if (isProviderError(error)) {
    return projectProviderError(error);
  }
  if (error instanceof Error) {
    return {
      name: error.name,
      message: "Unexpected error",
    };
  }
  return {
    name: "UnknownError",
    message: "Non-error value thrown",
  };
};
