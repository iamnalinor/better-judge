import { expect, it } from "vitest";

import { type LocalTestResult, summarizeLocalRun } from "@better-judge/contract";

const output = { id: "example", stdout: "", stderr: "" };
const unchecked: LocalTestResult = { ...output, verdict: "unchecked" };
const emptyExpected: LocalTestResult = { ...output, expected: "", verdict: "OK" };

it("returns the compiler log for the whole job", () => {
  expect(
    summarizeLocalRun({
      kind: "compileError",
      approximate: true,
      compilerLog: "Missing expression",
    }),
  ).toEqual({
    kind: "CE",
    compilerLog: "Missing expression",
  });
});

it("reports execution when there are zero graded tests", () => {
  expect(summarizeLocalRun({ kind: "executed", approximate: false, tests: [] })).toEqual({
    kind: "executed",
  });
  expect(summarizeLocalRun({ kind: "executed", approximate: false, tests: [unchecked] })).toEqual({
    kind: "executed",
  });
});

it("counts a matching empty reference and ignores custom input without a reference", () => {
  expect(
    summarizeLocalRun({ kind: "executed", approximate: false, tests: [unchecked, emptyExpected] }),
  ).toEqual({
    kind: "ok",
  });
});

it("keeps the identity and reason of each failed test in test order", () => {
  const reasons = ["WA", "RT", "TL", "ML"] as const;
  const failed = reasons.map((reason) => ({
    ...output,
    expected: "answer",
    id: reason,
    verdict: reason,
  }));
  expect(
    summarizeLocalRun({
      kind: "executed",
      approximate: false,
      tests: [emptyExpected, ...failed, unchecked],
    }),
  ).toEqual({
    kind: "partial",
    passed: 1,
    total: 5,
    failures: reasons.map((reason) => ({ id: reason, reason })),
  });
});

it("counts an empty reference even when every graded test fails", () => {
  expect(
    summarizeLocalRun({
      kind: "executed",
      approximate: true,
      tests: [{ ...output, expected: "", stdout: "unexpected", verdict: "WA" }],
    }),
  ).toEqual({
    kind: "partial",
    passed: 0,
    total: 1,
    failures: [{ id: "example", reason: "WA" }],
  });
});

it("grades expected crashes alongside output checks", () => {
  expect(
    summarizeLocalRun({
      kind: "executed",
      approximate: false,
      tests: [
        emptyExpected,
        unchecked,
        { ...output, id: "crashed", expectCrash: true, verdict: "OK" },
        { ...output, id: "normal", expectCrash: true, verdict: "WA" },
      ],
    }),
  ).toEqual({ kind: "partial", passed: 2, total: 3, failures: [{ id: "normal", reason: "WA" }] });
});
