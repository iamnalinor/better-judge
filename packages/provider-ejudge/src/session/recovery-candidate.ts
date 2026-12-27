import { z } from "zod";

import { languageId, problemId, type RunId, runId, type SubmitInput } from "@better-judge/contract";

import type { Client } from "../client/ejudge-client.ts";
import type { StartWindow } from "../client/server-clock.ts";

import { decode, numericId } from "../client/validation.ts";
import { downloadRun, rejectHtmlPage } from "./run-source.ts";

const BOM = "\u{FEFF}";

export type CandidateVerdict = "match" | "other" | "uncertain";
export type ListedCandidate = { readonly id: RunId; readonly listedAt: number };

const candidateStatusSchema = z
  .object({
    run: z
      .object({
        run_id: z.int().nonnegative(),
        prob_id: z.int().positive(),
        lang_id: z.int().positive().optional(),
        run_time: z.number(),
        run_time_us: z.number().optional(),
        is_src_enabled: z.boolean().optional(),
        is_minimal_report: z.boolean().optional(),
      })
      .loose(),
  })
  .loose();

type CandidateRow = z.infer<typeof candidateStatusSchema>["run"];
type TimingCheck =
  | { readonly kind: "fresh"; readonly submittedAt: number }
  | { readonly kind: "other" | "uncertain" };

function hasSameBytes(bytes: Uint8Array, text: string): boolean {
  const expected = new TextEncoder().encode(text);
  return expected.length === bytes.length && expected.every((byte, i) => byte === bytes[i]);
}

function compareSourceBytes(bytes: Uint8Array, source: string): CandidateVerdict {
  if (hasSameBytes(bytes, source)) {
    return "match";
  }
  // eJudge does not tell participants whether ignore_bom is enabled: treat a BOM-only difference as uncertain.
  if (source.startsWith(BOM) && hasSameBytes(bytes, source.slice(BOM.length))) {
    return "uncertain";
  }
  return "other";
}

async function checkSource(
  api: Client,
  { id, source }: { readonly id: RunId; readonly source: string },
  signal: AbortSignal,
): Promise<CandidateVerdict> {
  return await downloadRun(
    api,
    {
      id,
      consume: (file) => {
        const verdict = compareSourceBytes(file.bytes, source);
        if (verdict === "other") {
          rejectHtmlPage(file);
        }
        return verdict;
      },
    },
    signal,
  );
}

function checkCandidateTime(
  run: CandidateRow,
  { listedAt, earliestStart }: { readonly listedAt: number; readonly earliestStart: number },
): TimingCheck {
  if (!Number.isFinite(run.run_time) || run.run_time * 1000 !== listedAt) {
    return { kind: "uncertain" };
  }
  if (run.run_time_us === undefined) {
    return run.run_time * 1000 + 1000 <= earliestStart ? { kind: "other" } : { kind: "uncertain" };
  }
  if (
    !Number.isFinite(run.run_time_us) ||
    Math.floor(run.run_time_us / 1_000_000) !== Math.floor(run.run_time)
  ) {
    return { kind: "uncertain" };
  }
  const submittedAt = run.run_time_us / 1000;
  return submittedAt < earliestStart ? { kind: "other" } : { kind: "fresh", submittedAt };
}

function checkCandidateMetadata(
  run: CandidateRow,
  {
    candidate,
    input,
    window,
  }: {
    readonly candidate: ListedCandidate;
    readonly input: SubmitInput;
    readonly window: StartWindow;
  },
): TimingCheck {
  if (problemId(String(run.prob_id)) !== input.problemId || run.lang_id === undefined) {
    return { kind: "uncertain" };
  }
  if (languageId(String(run.lang_id)) !== input.languageId) {
    return { kind: "other" };
  }
  return checkCandidateTime(run, {
    listedAt: candidate.listedAt,
    earliestStart: window.earliestStart,
  });
}

export async function checkCandidate(
  api: Client,
  {
    candidate,
    input,
    startedAt,
  }: {
    readonly candidate: ListedCandidate;
    readonly input: SubmitInput;
    readonly startedAt: number;
  },
  signal: AbortSignal,
): Promise<CandidateVerdict> {
  const run = await api.json(
    { action: "run-status-json", params: { run_id: numericId(candidate.id, true) } },
    (r) => decode(candidateStatusSchema, r.result).run,
    signal,
  );
  if (runId(String(run.run_id)) !== candidate.id) {
    return "uncertain";
  }
  const window = api.clock.startWindow(startedAt);
  if (window === undefined) {
    return "uncertain";
  }
  const timing = checkCandidateMetadata(run, { candidate, input, window });
  if (timing.kind !== "fresh") {
    return timing.kind;
  }
  // eJudge omits source permissions from minimal reports, including while compiling or running.
  if ((run.is_src_enabled ?? run.is_minimal_report) !== true) {
    return "uncertain";
  }
  const sourceVerdict = await checkSource(api, { id: candidate.id, source: input.source }, signal);
  if (sourceVerdict !== "match") {
    return sourceVerdict;
  }
  // latestStart - 1000 > trueStart - 1000 regardless of response delivery delay.
  return timing.submittedAt >= Math.max(window.earliestStart, window.latestStart - 1000)
    ? "match"
    : "uncertain";
}
