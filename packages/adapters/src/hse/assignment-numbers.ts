import type { ProblemId, ProblemSummary } from "@better-judge/contract";

/** The group page lists "7"; the judge can name that task "02-7" in this contest. */
export const assignmentNumber = (name: string): string => name.replace(/^\d+-([1-9]\d*)$/u, "$1");

/** The only problem with this number, or `ambiguous` when `02-7` and `03-7` share it. */
export type AssignmentIndex = ReadonlyMap<string, "ambiguous" | ProblemSummary>;

export const assignmentIndex = (problems: readonly ProblemSummary[]): AssignmentIndex => {
  const index = new Map<string, "ambiguous" | ProblemSummary>();
  for (const problem of problems) {
    const number = assignmentNumber(problem.shortName);
    index.set(number, index.has(number) ? "ambiguous" : problem);
  }
  return index;
};

/** Short numbers for the screen. Problems that would share one keep the judge's names. */
export const assignmentLabels = (
  problems: readonly ProblemSummary[],
): ReadonlyMap<ProblemId, string> => {
  const index = assignmentIndex(problems);
  return new Map(
    problems.map(({ id, shortName }) => {
      const number = assignmentNumber(shortName);
      return [id, index.get(number) === "ambiguous" ? shortName : number];
    }),
  );
};
