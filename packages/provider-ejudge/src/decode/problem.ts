import { z } from "zod";

import {
  type DeadlineNote,
  languageId,
  type LanguageId,
  type ProblemDetails,
  problemId,
  type ProblemSummary,
  runId,
} from "@better-judge/contract";

import { decode, optional } from "../client/validation.ts";

const base = z
  .object({ id: z.int().positive(), short_name: z.string(), long_name: z.string().optional() })
  .loose();
function summary(row: z.infer<typeof base>): ProblemSummary {
  return {
    id: problemId(String(row.id)),
    shortName: row.short_name,
    ...optional("title", row.long_name),
  };
}
export const problemSummary: z.ZodType<ProblemSummary> = base.transform(summary);
const memory = z.union([
  z.int().nonnegative(),
  z.string().regex(/^\d+$/u).transform(Number).pipe(z.int().nonnegative()),
]);
const problem = base.extend({
  full_score: z.number().optional(),
  time_limit_ms: z.number().optional(),
  max_vm_size: memory.optional(),
  compilers: z.array(z.int().positive()).optional(),
});
const progress = z
  .object({
    is_viewable: z.boolean(),
    is_submittable: z.boolean(),
    is_solved: z.boolean().optional(),
    attempts: z.int().optional(),
    best_run: z.int().nonnegative().optional(),
    best_score: z.number().optional(),
    deadline: z.int().positive().optional(),
    next_soft_deadline: z.int().positive().optional(),
  })
  .loose();
export type ProblemResult = { details: ProblemDetails; notes: DeadlineNote[] };
function notes(id: ProblemDetails["id"], row: z.infer<typeof progress>): DeadlineNote[] {
  const result: DeadlineNote[] = [];
  if (row.deadline !== undefined) {
    result.push({
      at: row.deadline * 1000,
      problemId: id,
      title: "Дедлайн",
      blocksSubmission: true,
    });
  }
  if (row.next_soft_deadline !== undefined) {
    result.push({
      at: row.next_soft_deadline * 1000,
      problemId: id,
      title: "Мягкий дедлайн",
      note: "После этого срока за сдачу начисляется штраф.",
    });
  }
  return result;
}

export function decodeProblem(value: unknown, languages: readonly LanguageId[]): ProblemResult {
  const { problem: p, problem_status: s } = decode(
    z.object({ problem, problem_status: progress }).loose(),
    value,
  );
  const details = {
    ...summary(p),
    languages: p.compilers?.map((id) => languageId(String(id))) ?? languages,
    viewable: s.is_viewable,
    submittable: s.is_submittable,
    limits: { ...optional("timeMs", p.time_limit_ms), ...optional("memoryBytes", p.max_vm_size) },
    ...optional("fullScore", p.full_score),
    ...optional("solved", s.is_solved),
    ...optional("attempts", s.attempts),
    ...optional("bestScore", s.best_score),
    ...(s.best_run !== undefined && { bestRun: runId(String(s.best_run)) }),
  };
  return { details, notes: notes(details.id, s) };
}
