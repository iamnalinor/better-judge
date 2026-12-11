import { z } from "zod";

import type { ClarificationSummary, CustomRunResult } from "@better-judge/contract";

import { decode, optional } from "../client/validation.ts";
import { verdict } from "./verdict.ts";

const result = z
  .object({
    status: z.int().min(0).max(99),
    compiler_output: z.string().optional(),
    output: z.string().optional(),
    error: z.string().optional(),
    time: z.number().optional(),
    max_memory_used: z.number().optional(),
    max_rss: z.number().optional(),
  })
  .loose();
export function decodeCustom(value: unknown): CustomRunResult {
  const r = decode(result, value);
  return {
    verdict: verdict(r.status),
    ...optional("stdout", r.output),
    ...optional("stderr", r.error),
    ...optional("compilerLog", r.compiler_output),
    ...optional("timeMs", r.time),
    ...optional("memoryBytes", r.max_memory_used ?? r.max_rss),
  };
}
const message = z.object({ clar_id: z.int(), subject: z.string(), time_us: z.number() }).loose();
export function decodeMessages(
  value: unknown,
): readonly Extract<ClarificationSummary, { readonly sentAt: number }>[] {
  return decode(z.object({ messages: z.array(message) }).loose(), value).messages.map((r) => ({
    id: String(r.clar_id),
    subject: r.subject,
    sentAt: r.time_us / 1000,
  }));
}
