import { expect, it } from "vitest";

import {
  type ContestStatus,
  problemId,
  type ProblemSummary,
  runId,
  type RunSummary,
} from "@better-judge/contract";

import { problemResults, resultLabel } from "../src/screens/parts/problem-results.ts";
import { verdictDetailText, verdictShortLabel } from "../src/screens/parts/verdict-format.ts";

const run = (id: string, kind: "CE" | "OK" | "PT" | "WA", score: number): RunSummary => ({
  id: runId(id),
  problemId: problemId(id),
  submittedAt: Number(id),
  verdict: { kind },
  score,
});

const problem = (id: string, run?: RunSummary): ProblemSummary => ({
  id: problemId(id),
  shortName: id,
  ...(run !== undefined && { bestRun: run.id, bestScore: run.score ?? 0, fullScore: 1 }),
});

it("uses the credited verdict for HSE and keeps points for providers without the display override", () => {
  const credited = [run("1", "CE", 0), run("2", "OK", 1), run("3", "PT", 0), run("4", "WA", 0)];
  const status: ContestStatus = {
    ref: { contestId: "2", instance: { origin: "https://example.test", entryPath: "/" } },
    title: "Synthetic contest",
    scoreSystem: "points",
    problems: [
      ...credited.map((attempt) => problem(attempt.problemId, attempt)),
      problem("5"),
      problem("6", run("6", "OK", 1)),
    ],
    languages: [],
  };
  const runs = [
    ...credited,
    { ...run("7", "WA", 0), problemId: problemId("2") },
    { ...run("8", "CE", 0), problemId: problemId("6") },
  ];
  const labels = (status: ContestStatus) =>
    [...problemResults(status, runs).values()].map((result) => resultLabel(result));
  expect(labels({ ...status, showScores: false })).toEqual(["CE", "OK", "PT", "WA"]);
  expect(labels(status)).toEqual(["0/1", "1/1", "0/1", "0/1", "1/1"]);
});

it("shows the run's PT code without its numeric score only when the adapter requests it", () => {
  const attempt = run("1", "PT", 34);
  const hse = { ...attempt, showScores: false } as const;
  expect(verdictShortLabel(hse)).toBe("PT");
  expect(verdictDetailText(hse)).toBeNull();
  expect(verdictShortLabel(attempt)).toBe("34");
  expect(verdictDetailText(attempt)).toBe("34");
});
