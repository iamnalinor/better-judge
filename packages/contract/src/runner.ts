import type { ResourceLimits } from "./models/problem.ts";
import type { SampleTest } from "./models/statement.ts";
import type { LanguageId } from "./refs.ts";

export type CompileProfile = {
  readonly language: "c" | "cpp" | "python";
  readonly flags: readonly string[];
};

export type LocalTest = SampleTest & { readonly id: string };
export type RunJob = {
  readonly languageId: LanguageId;
  readonly source: string;
  readonly profile: CompileProfile;
  readonly tests: readonly LocalTest[];
  readonly limits: Required<ResourceLimits>;
};

type FailureReason = "ML" | "RT" | "TL" | "WA";

/** Ungraded input can still produce diagnostics, but never changes the pass count. */
export type LocalTestResult = (
  | { readonly expected: string; readonly verdict: "OK" | FailureReason }
  | { readonly expected?: never; readonly verdict: "unchecked" }
) & {
  readonly id: string;
  readonly stdout: string;
  readonly stderr: string;
  readonly timeMs?: number;
  readonly memoryBytes?: number;
};

export type RunReport =
  | { readonly kind: "compileError"; readonly compilerLog: string }
  | { readonly kind: "executed"; readonly tests: readonly LocalTestResult[] };

export type Runner = { readonly run: (job: RunJob, signal?: AbortSignal) => Promise<RunReport> };

type FailedTest = { readonly id: string; readonly reason: FailureReason };
export type LocalRunSummary =
  | { readonly kind: "CE"; readonly compilerLog: string }
  | { readonly kind: "executed" }
  | { readonly kind: "ok" }
  | {
      readonly kind: "partial";
      readonly passed: number;
      readonly total: number;
      readonly failures: readonly FailedTest[];
    };

export const summarizeLocalRun = (report: RunReport): LocalRunSummary => {
  if (report.kind === "compileError") {
    return { kind: "CE", compilerLog: report.compilerLog };
  }
  const graded = report.tests.filter((test) => test.expected !== undefined);
  if (graded.length === 0) {
    return { kind: "executed" };
  }
  const failures = graded.flatMap((test) =>
    test.verdict === "OK" ? [] : { id: test.id, reason: test.verdict },
  );
  return failures.length === 0
    ? { kind: "ok" }
    : { kind: "partial", passed: graded.length - failures.length, total: graded.length, failures };
};
