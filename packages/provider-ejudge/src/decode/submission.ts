import { z } from "zod";

import type { ClarificationSummary } from "@better-judge/contract";

import { decode } from "../client/validation.ts";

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
