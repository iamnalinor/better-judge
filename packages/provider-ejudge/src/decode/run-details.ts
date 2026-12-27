import { z } from "zod";

import type {
  RunDetails,
  RunTestSummary,
  TestData,
  TestDataKind,
  Verdict,
} from "@better-judge/contract";

import { decode, malformed, optional } from "../client/validation.ts";
import { runSummary } from "./runs.ts";
import { verdict } from "./verdict.ts";

const file = z
  .object({
    size: z.int().nonnegative().optional(),
    is_binary: z.boolean().optional(),
    is_too_big: z.boolean().optional(),
    data: z.string().optional(),
  })
  .loose()
  .transform(
    (r): TestData => ({
      ...optional("sizeBytes", r.size),
      ...optional("binary", r.is_binary),
      ...optional("tooLarge", r.is_too_big),
      ...optional("preview", r.data),
    }),
  )
  .optional();
const test = z
  .object({
    num: z.int().positive(),
    status: z.int().min(0).max(99).optional(),
    time_ms: z.number().optional(),
    max_memory_used: z.number().optional(),
    score: z.number().optional(),
    checker_comment: z.string().optional(),
    team_comment: z.string().optional(),
    is_visibility_full: z.boolean().optional(),
    args: file,
    input: file,
    output: file,
    correct: file,
    error: file,
    checker: file,
  })
  .loose();
function testData(r: z.infer<typeof test>): Partial<Record<TestDataKind, TestData>> {
  return {
    ...optional("args", r.args),
    ...optional("input", r.input),
    ...optional("output", r.output),
    ...optional("answer", r.correct),
    ...optional("stderr", r.error),
    ...optional("checker", r.checker),
  };
}

function visibleTests(rows: readonly z.infer<typeof test>[]) {
  return rows.flatMap((r) =>
    r.status === undefined
      ? []
      : {
          number: r.num,
          verdict: verdict(r.status),
          ...optional("timeMs", r.time_ms),
          ...optional("memoryBytes", r.max_memory_used),
          ...optional("score", r.score),
          ...optional("comment", r.team_comment ?? r.checker_comment),
          data: testData(r),
        },
  );
}
const content = z
  .object({ method: z.int(), size: z.int().nonnegative(), data: z.string() })
  .loose();
function compilerLog(c: undefined | z.infer<typeof content>): string | undefined {
  if (c?.method !== 1) {
    return undefined;
  }
  let binary: string;
  try {
    binary = atob(c.data);
  } catch {
    throw malformed();
  }
  if (binary.length !== c.size) {
    throw malformed();
  }
  const bytes = Uint8Array.from(binary, (char) => char.codePointAt(0) ?? 0);
  return new TextDecoder().decode(bytes);
}
const details = z
  .object({
    run: runSummary,
    compiler_output: z.object({ content: content.optional() }).loose().optional(),
    testing_report: z
      .object({ tests: z.array(test).optional() })
      .loose()
      .optional(),
  })
  .loose();
// Verdicts that stop on a test, as eJudge's own failed test number covers them.
const FAILING = new Set<Verdict["kind"]>(["WA", "TL", "WT", "ML", "RT", "PE"]);

/** eJudge names the failed test only in some scoring systems; otherwise the protocol shows it. */
const firstFailedTest = (verdict: Verdict, tests: readonly RunTestSummary[]): number | undefined =>
  FAILING.has(verdict.kind)
    ? tests.find((item) => FAILING.has(item.verdict.kind))?.number
    : undefined;

export const sourceAccessFields: Readonly<
  Record<"is_minimal_report" | "is_src_enabled", z.ZodOptional<z.ZodBoolean>>
> = {
  is_src_enabled: z.boolean().optional(),
  is_minimal_report: z.boolean().optional(),
};
const sourceStatus = z.object({ run: z.object(sourceAccessFields).loose() }).loose();

export type SourceAccess = "allowed" | "hidden" | "unknown";

/** eJudge omits source permissions from minimal reports, including while compiling or running. */
export function sourceAccess(run: {
  readonly is_src_enabled?: boolean | undefined;
  readonly is_minimal_report?: boolean | undefined;
}): SourceAccess {
  if (run.is_src_enabled === undefined && run.is_minimal_report === true) {
    return "unknown";
  }
  return run.is_src_enabled === true ? "allowed" : "hidden";
}

export const decodeSourceAccess = (value: unknown): SourceAccess =>
  sourceAccess(decode(sourceStatus, value).run);

export function decodeRun(value: unknown): RunDetails {
  const result = decode(details, value);
  const run = {
    ...result.run,
    ...optional("compilerLog", compilerLog(result.compiler_output?.content)),
  };
  const rows = result.testing_report?.tests;
  if (rows === undefined || rows.length === 0) {
    return { ...run, protocolDepth: "verdict" };
  }
  const tests = visibleTests(rows);
  const failedTest = run.failedTest ?? firstFailedTest(run.verdict, tests);
  return {
    ...run,
    ...optional("failedTest", failedTest),
    protocolDepth: rows.some(
      (r) => r.is_visibility_full === true || Object.keys(testData(r)).length > 0,
    )
      ? "testData"
      : "tests",
    tests,
  };
}
