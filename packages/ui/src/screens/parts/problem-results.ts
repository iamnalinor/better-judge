import {
  type ContestStatus,
  type ProblemId,
  type ProblemSummary,
  type RunSummary,
  withProblemResult,
} from "@better-judge/contract";

import { type Messages, ru } from "../../i18n/messages.ts";
import { summarizeProgress } from "./contest-progress.ts";
import { verdictShortLabel, verdictTooltip } from "./verdict-format.ts";

type ProblemPoints = {
  readonly score: number;
  readonly fullScore?: number;
};

/** A credited result need not have a corresponding run in the current page of history. */
export type ProblemResult = Pick<
  RunSummary,
  "failedTest" | "passedTests" | "score" | "showScores" | "verdict"
> & {
  readonly id?: RunSummary["id"];
  readonly points?: ProblemPoints;
};

const formatPoints = ({ score, fullScore }: ProblemPoints, m: Messages): string =>
  fullScore === undefined ? m.number(score) : `${m.number(score)}/${m.number(fullScore)}`;

export const resultLabel = (result: ProblemResult, m: Messages = ru): string =>
  result.points === undefined ? verdictShortLabel(result, m) : formatPoints(result.points, m);

export const resultTooltip = (result: ProblemResult, m: Messages = ru): string =>
  result.points === undefined
    ? verdictTooltip(result, m)
    : `${verdictTooltip({ verdict: result.verdict }, m)} · ${formatPoints(result.points, m)}`;

type ProblemRuns = {
  readonly best: RunSummary | undefined;
  readonly latest: RunSummary | undefined;
  readonly hasAccepted: boolean;
};

const pointsResult = (
  problem: ProblemSummary,
  best: RunSummary | undefined,
): ProblemResult | undefined => {
  const score = problem.bestScore ?? best?.score;
  if (score === undefined) {
    return undefined;
  }
  const points: ProblemPoints =
    problem.fullScore === undefined ? { score } : { score, fullScore: problem.fullScore };
  const isSolved = problem.solved ?? best?.verdict.kind === "OK";
  return { verdict: { kind: isSolved ? "OK" : "PT" }, points };
};

const binaryResult = (problem: ProblemSummary, runs: ProblemRuns): ProblemResult | undefined => {
  if (problem.solved ?? (problem.bestRun === undefined && runs.hasAccepted)) {
    return { verdict: { kind: "OK" } };
  }
  const credited = runs.best ?? runs.latest;
  return credited?.verdict.kind === "PT" ? { verdict: credited.verdict } : credited;
};

const creditedResult = (
  system: ContestStatus["scoreSystem"],
  problem: ProblemSummary,
  runs: ProblemRuns,
): ProblemResult | undefined => {
  if (system === "binary") {
    return binaryResult(problem, runs);
  }
  const points = system === "points" ? pointsResult(problem, runs.best) : undefined;
  if (points !== undefined) {
    return points;
  }
  return problem.solved === true ? { verdict: { kind: "OK" } } : (runs.best ?? runs.latest);
};

const verdictOnly = (
  system: ContestStatus["scoreSystem"],
  problem: ProblemSummary,
  runs: ProblemRuns,
): ProblemResult | undefined => {
  // An official credited run can only be labelled with that run's verdict.
  const hasCredit =
    problem.bestRun !== undefined ||
    problem.solved === true ||
    (system === "points" && problem.bestScore !== undefined);
  const run = hasCredit ? runs.best : runs.latest;
  return run === undefined ? undefined : { ...run, showScores: false };
};

export const problemResults = (
  status: ContestStatus,
  runs: readonly RunSummary[],
  active?: ProblemSummary,
): ReadonlyMap<ProblemId, ProblemResult> => {
  const { latest, solved } = summarizeProgress(runs);
  const byId = new Map(runs.map((run) => [run.id, run]));
  const results = new Map<ProblemId, ProblemResult>();
  const selectResult = status.showScores === false ? verdictOnly : creditedResult;
  for (const summary of status.problems) {
    const problem = active?.id === summary.id ? withProblemResult(summary, active) : summary;
    const best = problem.bestRun === undefined ? undefined : byId.get(problem.bestRun);
    const result = selectResult(status.scoreSystem, problem, {
      best: best?.problemId === problem.id ? best : undefined,
      latest: latest.get(problem.id),
      hasAccepted: solved.has(problem.id),
    });
    if (result !== undefined) {
      results.set(problem.id, result);
    }
  }
  return results;
};
