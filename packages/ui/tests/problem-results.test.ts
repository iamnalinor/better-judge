import { expect, it } from "vitest";

import {
  type ContestStatus,
  problemId,
  type ProblemSummary,
  runId,
  type RunSummary,
} from "@better-judge/contract";

import { en } from "../src/english.ts";
import { ru } from "../src/i18n/messages.ts";
import { countAccepted } from "../src/screens/parts/contest-progress.ts";
import {
  problemResults,
  resultLabel,
  resultTooltip,
} from "../src/screens/parts/problem-results.ts";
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
  scoreSystem: "binary" | "points",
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
  expect(labelFor("points", { bestRun: best.id, fullScore: 60 }, [best, newer])).toBe("0/60");
  expect(labelFor("points", { bestScore: 12 }, [best, newer])).toBe("12");
  expect(labelFor("points", { bestScore: 0 }, [])).toBe("0");
  expect(labelFor("points", { bestScore: 75, fullScore: 75, solved: true }, [])).toBe("75/75");
});

it("keeps the ACM verdict without scores when the list is incomplete", () => {
  expect(labelFor("binary", { solved: true, bestScore: 12 }, [newer])).toBe("OK");
  expect(labelFor("binary", { bestRun: best.id }, [best, newer])).toBe("PT");
  expect(
    labelFor("binary", { bestRun: best.id }, [{ ...best, verdict: { kind: "OK" } }, newer]),
  ).toBe("OK");
  expect(labelFor("binary", {}, [newer])).toBe("WA");
  expect(labelFor("binary", {}, [{ ...newer, verdict: { kind: "AC" } }])).toBe("AC");
});

it("replaces a stale Kirov score when the new snapshot omits zero", () => {
  const status: ContestStatus = {
    ref: TEST_CONTEST_REF,
    title: "Test",
    scoreSystem: "points",
    languages: [],
    problems: [{ ...problem, bestScore: 60, solved: true, fullScore: 60 }],
  };
  const results = problemResults(status, [best, newer], {
    ...problem,
    bestRun: best.id,
    fullScore: 60,
  });
  expect(results.get(problem.id)).toMatchObject({
    points: { score: 0, fullScore: 60 },
    verdict: { kind: "PT" },
  });
});

it("formats fractional problem points according to the active locale", () => {
  const status: ContestStatus = {
    ref: TEST_CONTEST_REF,
    title: "Test",
    scoreSystem: "points",
    languages: [],
    problems: [{ ...problem, bestScore: 12.5, fullScore: 25.5 }],
  };
  const result = problemResults(status, []).get(problem.id);
  expect(result).toBeDefined();
  if (result === undefined) {
    throw new Error("Missing problem result");
  }
  expect(resultLabel(result, ru)).toBe("12,5/25,5");
  expect(resultTooltip(result, ru)).toContain("12,5/25,5");
  expect(resultLabel(result, en)).toBe("12.5/25.5");
  expect(resultTooltip(result, en)).toContain("12.5/25.5");
});

it("counts OK and AC once per visible task without converting AC to a judge score", () => {
  const ac = { ...best, verdict: { kind: "AC" as const } };
  const other = { id: problemId("2"), shortName: "B" };
  const ok = { ...newer, problemId: other.id, verdict: { kind: "OK" as const } };
  expect(countAccepted([ok, ac], [{ ...problem, solved: false }, other])).toBe(2);
  expect(countAccepted([ok, ac, ac], [problem])).toBe(1);
  expect(countAccepted([newer, ac], [problem])).toBe(0);
  expect(countAccepted([{ ...newer, verdict: { kind: "PR" } }], [problem])).toBe(0);
  expect(countAccepted([ac, { ...newer, verdict: { kind: "RUN" } }], [problem])).toBe(1);
  expect(countAccepted([], [{ ...problem, solved: true }])).toBe(1);
});
