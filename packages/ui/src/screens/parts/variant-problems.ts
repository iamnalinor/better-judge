import type { ProblemId, ProblemSummary } from "@better-judge/contract";

export const variantProblems = (
  problems: readonly ProblemSummary[],
  variant: readonly ProblemId[] | undefined,
): readonly ProblemSummary[] => {
  if (variant === undefined || variant.length === 0) {
    return problems;
  }
  const ids = new Set(variant);
  return problems.filter(({ id }) => ids.has(id));
};
