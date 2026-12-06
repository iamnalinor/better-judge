import { z } from "zod";

import type { ContestRef, ContestStatus } from "@better-judge/contract";

import type { Reply } from "../client/envelope.ts";

import { decode, malformed, optional } from "../client/validation.ts";
import { compiler } from "./language.ts";
import { problemSummary } from "./problem.ts";

const timestamp = z
  .int()
  .nonnegative()
  .transform((n) => n * 1000)
  .optional();
const contest = z
  .object({
    id: z.int().positive(),
    name: z.string().optional(),
    is_stopped: z.boolean().optional(),
    is_started: z.boolean().optional(),
    is_frozen: z.boolean().optional(),
    start_time: timestamp,
    scheduled_start_time: timestamp,
    stop_time: timestamp,
    expected_stop_time: timestamp,
    scheduled_finish_time: timestamp,
  })
  .loose();
const status = z
  .object({
    contest,
    compilers: z.array(compiler).default([]),
    problems: z.array(problemSummary).default([]),
  })
  .loose();
function phase(c: z.infer<typeof contest>): ContestStatus["phase"] {
  if (c.is_stopped === true) {
    return "finished";
  }
  if (c.is_frozen === true) {
    return "frozen";
  }
  if (c.is_started !== undefined) {
    return c.is_started ? "running" : "notStarted";
  }
  return undefined;
}

export function decodeContest(ref: ContestRef, reply: Reply): ContestStatus {
  const { contest: c, problems, compilers: languages } = decode(status, reply.result);
  if (String(c.id) !== ref.contestId) {
    throw malformed();
  }
  const clock = reply.server_time === undefined ? undefined : reply.server_time * 1000;
  return {
    ref,
    title: c.name ?? ref.contestId,
    problems,
    languages,
    ...optional("phase", phase(c)),
    ...optional("startsAt", c.start_time ?? c.scheduled_start_time),
    ...optional("endsAt", c.stop_time ?? c.expected_stop_time ?? c.scheduled_finish_time),
    ...(clock !== undefined && { serverTime: clock, clockOffsetMs: clock - Date.now() }),
  };
}

/** Fields the contract keeps out of ContestStatus but legacy features need: the virtual flag of
the contest and its real start time (never the scheduled substitute used by ContestStatus.startsAt). */
const flags = z
  .object({
    contest: z.object({ is_virtual: z.boolean().optional(), start_time: timestamp }).loose(),
  })
  .loose();
export type ContestFlags = { readonly virtual: boolean; readonly startedAt?: number };
export function decodeContestFlags(reply: Reply): ContestFlags {
  const { contest } = decode(flags, reply.result);
  return { virtual: contest.is_virtual ?? false, ...optional("startedAt", contest.start_time) };
}
