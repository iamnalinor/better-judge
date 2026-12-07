import type { ProblemId, RunSummary } from "@better-judge/contract";

export const summarizeProgress = (
  runs: readonly RunSummary[],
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
    if (run.verdict.kind === "OK" || run.verdict.kind === "AC") {
      solved.add(run.problemId);
    }
  }
  return { latest, solved };
};
