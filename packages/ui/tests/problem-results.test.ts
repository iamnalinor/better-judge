import { expect, it } from "vitest";

import {
  type ContestStatus,
  problemId,
  type ProblemSummary,
  runId,
  type RunSummary,
} from "@better-judge/contract";

import { problemResults, resultLabel } from "../src/screens/parts/problem-results.ts";
import { TEST_CONTEST_REF } from "./support/mock-provider.ts";

const problem = { id: problemId("1"), shortName: "A" };
const best: RunSummary = {
  id: runId("0"),
  problemId: problem.id,
  submittedAt: 1,
  verdict: { kind: "PT" },
  score: 0,
};
const newer: RunSummary = {
  id: runId("1"),
  problemId: problem.id,
  submittedAt: 2,
  verdict: { kind: "WA" },
};

const labelFor = (
  scoreSystem: "acm" | "kirov",
  progress: Partial<ProblemSummary>,
  runs: readonly RunSummary[],
) => {
  const status: ContestStatus = {
    ref: TEST_CONTEST_REF,
    title: "Test",
    scoreSystem,
    languages: [],
    problems: [{ ...problem, ...progress }],
  };
  const result = problemResults(status, runs).get(problem.id);
  return result === undefined ? undefined : resultLabel(result);
};

it("uses the credited Kirov run when zero is omitted and never invents a maximum", () => {
  expect(labelFor("kirov", { bestRun: best.id, fullScore: 60 }, [best, newer])).toBe("0/60");
  expect(labelFor("kirov", { bestScore: 12 }, [best, newer])).toBe("12");
  expect(labelFor("kirov", { bestScore: 0 }, [])).toBe("0");
  expect(labelFor("kirov", { bestScore: 75, fullScore: 75, solved: true }, [])).toBe("75/75");
});

it("keeps the ACM verdict without scores when the list is incomplete", () => {
  expect(labelFor("acm", { solved: true, bestScore: 12 }, [newer])).toBe("OK");
  expect(labelFor("acm", { bestRun: best.id }, [best, newer])).toBe("PT");
  expect(labelFor("acm", { bestRun: best.id }, [{ ...best, verdict: { kind: "OK" } }, newer])).toBe(
    "OK",
  );
  expect(labelFor("acm", {}, [newer])).toBe("WA");
  expect(labelFor("acm", {}, [{ ...newer, verdict: { kind: "AC" } }])).toBe("AC");
});

it("replaces a stale Kirov score when the new snapshot omits zero", () => {
  const status: ContestStatus = {
    ref: TEST_CONTEST_REF,
    title: "Test",
    scoreSystem: "kirov",
    languages: [],
    problems: [{ ...problem, bestScore: 60, solved: true, fullScore: 60 }],
  };
  const results = problemResults(status, [best, newer], {
    ...problem,
    bestRun: best.id,
    fullScore: 60,
  });
  expect(results.get(problem.id)).toMatchObject({ points: "0/60", verdict: { kind: "PT" } });
});
