import assert from "node:assert/strict";

import type { LocalTestResult } from "@better-judge/contract";

type Run = Window["judge"]["run"];
type Job = Parameters<Run>[0];

/** Test results of a job that must compile; the compiler log explains a compile error. */
export async function executed(run: Run, job: Job): Promise<readonly LocalTestResult[]> {
  const report = await run(job);
  assert.equal(
    report.kind,
    "executed",
    report.kind === "compileError" ? report.compilerLog : undefined,
  );
  return report.tests;
}
