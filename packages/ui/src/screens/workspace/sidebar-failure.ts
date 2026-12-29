import { isProviderError } from "@better-judge/contract";

import { type Messages, ru } from "../../i18n/messages.ts";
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

/** Beyond this many, the sentence counts problems; the diagnostic still names each one. */
const MAX_NAMED_PROBLEMS = 3;

const problemsPhrase = (m: Messages, problems: readonly FailedProblem[]): string | undefined => {
  const count = problems.length;
  if (count === 0) {
    return undefined;
  }
  if (count > MAX_NAMED_PROBLEMS) {
    return m.resultCount(count);
  }
  const names = problems.map(({ shortName }) => shortName).join(", ");
  return count === 1 ? m.problemResult(names) : m.problemResults(names);
};

/** Describes what the problem list could not load, or nothing when every read succeeded. */
export const sidebarFailure = (
  {
    runsError,
    problems,
  }: {
    readonly runsError: unknown;
    readonly problems: readonly FailedProblem[];
  },
  m: Messages = ru,
): SidebarFailure | undefined => {
  const parts = [
    runsError === undefined ? undefined : m.submissionsLower,
    problemsPhrase(m, problems),
  ].filter((part) => part !== undefined);
  if (parts.length === 0) {
    return undefined;
  }
  const errors = [runsError, ...problems.map(({ error }) => error)];
  const hint = errors.some((error) => isConnectionLoss(error)) ? m.checkConnectionHint : "";
  const retryAt = Math.max(
    ...errors.map((error) => (isProviderError(error) ? (error.retryAt ?? 0) : 0)),
  );
  const lines = [
    ...(runsError === undefined ? [] : [m.submissionsError(formatInlineError(runsError, { m }))]),
    ...problems.map(({ shortName, error }) =>
      m.problemState(shortName, formatInlineError(error, { m })),
    ),
  ];
  return {
    headline: m.failedLoad(parts.join(m.and), hint),
    diagnostic: lines.join("\n"),
    ...(retryAt > 0 && { retryAt }),
  };
};
