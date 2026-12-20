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

it.each([
  [{ kind: "WA" }, { failedTest: 7 }, "тест 7"],
  [{ kind: "TL" }, { failedTest: 7, passedTests: 6 }, "тест 7"],
  [{ kind: "RT" }, { passedTests: 1 }, null],
  [{ kind: "WA" }, { passedTests: 3 }, null],
  [{ kind: "WT" }, { passedTests: 11 }, null],
  [{ kind: "WA" }, { failedTest: 0, passedTests: 2 }, null],
  [{ kind: "WA" }, {}, null],
  [{ kind: "OK" }, { passedTests: 5 }, null],
  [{ kind: "CE" }, { failedTest: 1 }, null],
] as const)("describes a %o run with %o as %s", (verdict, tests, detail) => {
  const attempt: RunSummary = {
    id: runId("1"),
    problemId: problemId("1"),
    submittedAt: 1,
    verdict,
    ...tests,
  };
  expect(verdictDetailText(attempt)).toBe(detail);
  expect(verdictDetailText({ ...attempt, showScores: false })).toBe(detail);
});
