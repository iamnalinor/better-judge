import { isProviderError } from "@better-judge/contract";

import { formatInlineError } from "../parts/error-view.ts";

export type SidebarFailure = {
  /** One plain sentence for the reader; the causes stay in the diagnostic. */
  readonly headline: string;
  /** One line per failed read, for copying into a report. */
  readonly diagnostic: string;
  /** The latest moment a server allows another attempt, when any of them said so. */
  readonly retryAt?: number;
};

type FailedProblem = { readonly shortName: string; readonly error: unknown };

const isConnectionLoss = (error: unknown): boolean =>
  isProviderError(error) && (error.kind === "offline" || error.kind === "timeout");

const problemsPhrase = (problems: readonly FailedProblem[]): string | undefined => {
  const names = problems.map(({ shortName }) => shortName).join(", ");
  if (problems.length === 0) {
    return undefined;
  }
  return problems.length === 1 ? `результат по задаче ${names}` : `результаты по задачам ${names}`;
};

/** Describes what the problem list could not load, or nothing when every read succeeded. */
export const sidebarFailure = ({
  runsError,
  problems,
}: {
  readonly runsError: unknown;
  readonly problems: readonly FailedProblem[];
}): SidebarFailure | undefined => {
  const parts = [runsError === undefined ? undefined : "посылки", problemsPhrase(problems)].filter(
    (part) => part !== undefined,
  );
  if (parts.length === 0) {
    return undefined;
  }
  const errors = [runsError, ...problems.map(({ error }) => error)];
  const hint = errors.some((error) => isConnectionLoss(error)) ? " Проверь соединение." : "";
  const retryAt = Math.max(
    ...errors.map((error) => (isProviderError(error) ? (error.retryAt ?? 0) : 0)),
  );
  const lines = [
    ...(runsError === undefined ? [] : [`Посылки: ${formatInlineError(runsError)}`]),
    ...problems.map(({ shortName, error }) => `Задача ${shortName}: ${formatInlineError(error)}`),
  ];
  return {
    headline: `Не удалось загрузить ${parts.join(" и ")}.${hint}`,
    diagnostic: lines.join("\n"),
    ...(retryAt > 0 && { retryAt }),
  };
};
