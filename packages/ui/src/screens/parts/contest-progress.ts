import type { ProblemId, ProblemSummary, RunSummary } from "@better-judge/contract";

import { isPollableVerdict } from "./verdict-format.ts";

// The prototype's task counter uses the last completed run, independently of credited points.
export const countAccepted = (
  runs: readonly RunSummary[],
  problems: readonly ProblemSummary[],
): number => {
  const { latest } = summarizeProgress(runs.filter(({ verdict }) => !isPollableVerdict(verdict)));
  return problems.filter((problem) => {
    const kind = latest.get(problem.id)?.verdict.kind;
    return kind === undefined ? problem.solved === true : kind === "OK" || kind === "AC";
  }).length;
};

export const summarizeProgress = (
  runs: readonly RunSummary[],
  problems: readonly ProblemSummary[] = [],
): {
  readonly latest: ReadonlyMap<ProblemId, RunSummary>;
  readonly solved: ReadonlySet<ProblemId>;
} => {
  const latest = new Map<ProblemId, RunSummary>();
  const solved = new Set<ProblemId>();
  for (const run of runs) {
    if (run.submittedAt >= (latest.get(run.problemId)?.submittedAt ?? -Infinity)) {
      latest.set(run.problemId, run);
    }
    if (run.verdict.kind === "OK") {
      solved.add(run.problemId);
    }
  }
  for (const problem of problems) {
    if (problem.solved === true) {
      solved.add(problem.id);
    } else if (problem.solved === false) {
      solved.delete(problem.id);
    }
  }
  return { latest, solved };
};
