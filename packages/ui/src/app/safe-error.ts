import {
  isProviderError,
  type ProviderError,
  type ProviderErrorKind,
} from "@better-judge/contract";

type ProviderDiagnostics = {
  readonly kind: ProviderErrorKind;
  readonly retryable: boolean;
  readonly message: string;
  readonly detail?: string;
};

export type SafeProviderError = ProviderDiagnostics & { readonly userMessage?: string };

export type SafeLogError =
  | ProviderDiagnostics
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

const diagnostics = (error: ProviderError): ProviderDiagnostics => {
  const detail = extractProviderDetail(error);
  return {
    kind: error.kind,
    retryable: error.retryable,
    message: error.message,
    ...(detail !== undefined && { detail }),
  };
};

export const projectProviderError = (error: ProviderError): SafeProviderError => {
  const userMessage = error.userMessage?.trim();
  return {
    ...diagnostics(error),
    ...(userMessage !== undefined && userMessage !== "" && { userMessage }),
  };
};

export const loginErrorMessage = (error: SafeProviderError | undefined): string | undefined =>
  error?.userMessage ??
  (error?.kind === "invalidCredentials" ? "Неверный логин или пароль" : undefined);

/** Projects an unknown error into a log-safe plain object without cause, stack, or raw payloads. */
export const projectErrorForLog = (error: unknown): SafeLogError => {
  if (isProviderError(error)) {
    return diagnostics(error);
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
