import { safeDiagnostic } from "@better-judge/transport-ext";

export const diagnostic = (operation: string, error: unknown): string =>
  `${operation}: ${safeDiagnostic(error)}`;

export const reportFailure = (operation: string, error: unknown): void => {
  // eslint-disable-next-line no-console -- These tasks run outside an extension window.
  console.error(diagnostic(operation, error));
};
