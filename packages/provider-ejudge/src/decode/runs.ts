import { z } from "zod";

import { languageId, problemId, runId, type RunSummary } from "@better-judge/contract";

import { decode, optional } from "../client/validation.ts";
import { verdict } from "./verdict.ts";

const number = z.number().optional();
const row = z
  .object({
    run_id: z.int().nonnegative(),
    prob_id: z.int().positive(),
    status: z.int().min(0).max(99),
    run_time: z.number(),
    run_time_us: number,
    lang_id: z.int().positive().optional(),
    time_ms: number,
    max_memory_used: number,
    max_rss: number,
    failed_test: number,
    passed_tests: number,
    score: number,
  })
  .loose();
export const runSummary: z.ZodType<RunSummary> = row.transform((r) => ({
  id: runId(String(r.run_id)),
  problemId: problemId(String(r.prob_id)),
  submittedAt: r.run_time_us === undefined ? r.run_time * 1000 : r.run_time_us / 1000,
  verdict: verdict(r.status),
  ...(r.lang_id !== undefined && { languageId: languageId(String(r.lang_id)) }),
  ...optional("timeMs", r.time_ms),
  ...optional("memoryBytes", r.max_memory_used ?? r.max_rss),
  // 0 means the judge did not name a test, not a test number.
  ...optional(
    "failedTest",
    r.failed_test !== undefined && r.failed_test > 0 ? r.failed_test : undefined,
  ),
  ...optional("passedTests", r.passed_tests),
  ...optional("score", r.score),
}));
const header = z.object({ status: z.int() }).loose();
const list = z.object({ runs: z.array(header) }).loose();
export function decodeRuns(value: unknown): readonly RunSummary[] {
  return decode(list, value)
    .runs.filter((r) => ![20, 21, 22, 95].includes(r.status))
    .map((r) => decode(runSummary, r));
}
