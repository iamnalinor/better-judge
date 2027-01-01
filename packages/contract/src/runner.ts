import type { Language, LanguageFamily } from "./models/language.ts";
import type { ResourceLimits } from "./models/problem.ts";
import type { SampleTest } from "./models/statement.ts";

export type LocalTest = SampleTest & {
  readonly id: string;
  /** Require a runtime error in addition to any stdout expectation. */
  readonly expectCrash?: boolean;
};
export type LocalCompileOptions = {
  /** Options published for this language by the current contest. */
  readonly published?: string;
  /** Explicit local override, including an empty string to remove published options. */
  readonly manual?: string;
};

export type AppliedCompileOptions = {
  readonly source: "manual" | "published";
  readonly text: string;
  readonly unsupported: readonly string[];
};

/**
`download` counts the compressed toolchain bytes received so far; the total is not known in advance.
`start` initializes the downloaded toolchain. Both happen only when the toolchain is not loaded yet,
including while the job waits for another job or a preload that loads it.
*/
export type RunProgress =
  | { readonly phase: "compile" }
  | { readonly phase: "download"; readonly loadedBytes: number }
  | { readonly phase: "start" }
  | { readonly phase: "test"; readonly index: number; readonly total: number };

export type RunJob = {
  readonly language: Language;
  readonly source: string;
  readonly tests: readonly LocalTest[];
  readonly limits: Required<ResourceLimits>;
  readonly compileOptions?: LocalCompileOptions;
  readonly onProgress?: (progress: RunProgress) => void;
};

type RuntimeFailure = "ML" | "RT" | "TL";
type FailureReason = "WA" | RuntimeFailure;

/** Runner-generated detail, kept separate from program output for localization at display time. */
export type RunDiagnostic =
  | { readonly kind: "exit"; readonly code: number }
  | { readonly kind: "memory"; readonly limit: number; readonly requested?: number }
  | {
      readonly kind: "output";
      readonly stream: "both" | "stderr" | "stdout";
      readonly limit: number;
    }
  | { readonly kind: "runtime" | "stackOverflow" }
  | { readonly kind: "trap"; readonly message: string };

/** Ungraded input can still fail with TL/RT/ML or produce diagnostics, without changing graded pass count. */
export type LocalTestResult = (
  | {
      readonly expectCrash: true;
      readonly expected?: string;
      /** True when a runtime error occurred, even if the captured stdout was wrong. */
      readonly crashed?: boolean;
      readonly verdict: "OK" | FailureReason;
    }
  | { readonly expected: string; readonly verdict: "OK" | FailureReason }
  | { readonly expected?: never; readonly verdict: "unchecked" }
  | { readonly expected?: never; readonly verdict: RuntimeFailure }
) & {
  readonly id: string;
  readonly stdout: string;
  readonly stderr: string;
  readonly diagnostic?: RunDiagnostic;
  readonly timeMs?: number;
  readonly memoryBytes?: number;
};

/** approximate is true when the contest toolchain had no match and the runner used its default profile. */
export type RunReport = { readonly compileOptions?: AppliedCompileOptions } & (
  | { readonly kind: "compileError"; readonly compilerLog: string; readonly approximate: boolean }
  | {
      readonly kind: "executed";
      readonly tests: readonly LocalTestResult[];
      readonly approximate: boolean;
    }
);

export type Runner = {
  /** The UI offers local execution when the contest language has a toolchain in one of these families. */
  readonly families: readonly LanguageFamily[];
  readonly run: (job: RunJob, signal?: AbortSignal) => Promise<RunReport>;
};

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
  const graded = report.tests.filter(
    (test) => test.expected !== undefined || "expectCrash" in test,
  );
  if (graded.length === 0) {
    const failures = report.tests.flatMap((test) =>
      test.verdict === "unchecked" || test.verdict === "OK"
        ? []
        : { id: test.id, reason: test.verdict },
    );
    return failures.length === 0
      ? { kind: "executed" }
      : {
          kind: "partial",
          passed: report.tests.length - failures.length,
          total: report.tests.length,
          failures,
        };
  }
  const failures = graded.flatMap((test) =>
    test.verdict === "OK" ? [] : { id: test.id, reason: test.verdict },
  );
  return failures.length === 0
    ? { kind: "ok" }
    : { kind: "partial", passed: graded.length - failures.length, total: graded.length, failures };
};
