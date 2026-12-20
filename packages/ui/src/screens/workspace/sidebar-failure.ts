import { isProviderError } from "@better-judge/contract";

import { formatInlineError } from "../parts/error-view.ts";
import { plural } from "../parts/format.ts";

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

/** Beyond this many, the sentence counts problems; the diagnostic still names each one. */
const MAX_NAMED_PROBLEMS = 3;

const problemsPhrase = (problems: readonly FailedProblem[]): string | undefined => {
  const count = problems.length;
  if (count === 0) {
    return undefined;
  }
  if (count > MAX_NAMED_PROBLEMS) {
    return `результаты по ${String(count)} ${plural(count, ["задаче", "задачам", "задачам"])}`;
  }
  const names = problems.map(({ shortName }) => shortName).join(", ");
  return count === 1 ? `результат по задаче ${names}` : `результаты по задачам ${names}`;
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
