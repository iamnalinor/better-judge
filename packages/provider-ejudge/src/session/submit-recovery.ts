import { z } from "zod";

import {
  isProviderError,
  languageId,
  problemId,
  type RunId,
  runId,
  type SubmitInput,
} from "@better-judge/contract";

import type { Client } from "../client/ejudge-client.ts";

import { checkLoginPage } from "../client/envelope.ts";
import { checkAborted } from "../client/retry-policy.ts";
import { decode, malformed, numericId } from "../client/validation.ts";
import { decodeRuns } from "../decode/runs.ts";
import { downloadRun } from "./run-source.ts";
import { type ServerClock, serverClock, type StartWindow } from "./server-clock.ts";

/** Pauses before each look at the run list. A server can finish a submission after the connection drops. */
const PAUSES_MS = [0, 1000, 2000];
const TIME_LIMIT_MS = 10_000;
const MAX_REQUESTS = 10;
const MAX_CANDIDATES = 3;
const BOM = "\u{FEFF}";
const BUDGET_EXHAUSTED = new Error("recovery budget exhausted");

export type LostSubmission = {
  readonly input: SubmitInput;
  /** `performance.now()` just before the submission was sent. */
  readonly startedAt: number;
  /** The judge answered, so it is done with any earlier copy and one look at the list is enough. */
  readonly isRejected: boolean;
  /** Server-requested retry moment (Unix ms) from the initial rejection, when present. */
  readonly initialRetryAt?: number;
  /** Runs that cannot belong to this submission: seen before it or already returned for another one. */
  readonly isTaken: (id: RunId) => boolean;
  /** Records any run ID observed during recovery so later submissions never mistake it for a new one. */
  readonly rememberRun: (id: RunId) => void;
  /** Atomically reserves a unique matching run ID if no overlapping identical submission can own it. */
  readonly claim: (id: RunId) => boolean;
};

/**
- `found`: exactly one run with this source and language appeared since the submission started.
- `absent`: the list was read and holds no such run.
- `unknown`: the search failed, ran out of its limits, saw incomplete data or found several matches.
*/
export type Recovery =
  | { readonly kind: "absent" | "unknown" }
  | { readonly kind: "found"; readonly runId: RunId };

type CandidateVerdict = "match" | "other" | "uncertain";
type ListedCandidate = { readonly id: RunId; readonly listedAt: number };
type Step = Recovery | { readonly kind: "retry"; readonly retryAt?: number };
type SearchContext = { readonly clock: ServerClock; readonly lost: LostSubmission };

const UNKNOWN: Recovery = { kind: "unknown" };
const ABSENT: Recovery = { kind: "absent" };

const candidateStatusSchema = z
  .object({
    run: z
      .object({
        run_id: z.int().nonnegative(),
        prob_id: z.int().positive(),
        lang_id: z.int().positive().optional(),
        run_time: z.number(),
        run_time_us: z.number().optional(),
      })
      .loose(),
  })
  .loose();

type CandidateRow = z.infer<typeof candidateStatusSchema>["run"];

async function pause(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) {
    return;
  }
  const { promise, resolve } = Promise.withResolvers<undefined>();
  const finish = () => {
    resolve(undefined);
  };
  const timer = setTimeout(finish, ms);
  signal.addEventListener("abort", finish, { once: true });
  await promise;
  clearTimeout(timer);
  signal.removeEventListener("abort", finish);
}

/** Counts requests across the whole search and leaves repeating a failed read to its own schedule. */
function limited(api: Client): Client {
  let left = MAX_REQUESTS;
  const spend = () => {
    if (left === 0) {
      throw BUDGET_EXHAUSTED;
    }
    left--;
  };
  return {
    ...(api.clock !== undefined && { clock: api.clock }),
    read: async (call, consume, signal) => {
      spend();
      return await api.read({ ...call, shouldRetryRead: false }, consume, signal);
    },
    json: async (call, parse, signal) => {
      spend();
      return await api.json({ ...call, shouldRetryRead: false }, parse, signal);
    },
  };
}

function bytesEqual(bytes: Uint8Array, text: string): boolean {
  const expected = new TextEncoder().encode(text);
  return expected.length === bytes.length && expected.every((byte, i) => byte === bytes[i]);
}

function compareSourceBytes(bytes: Uint8Array, source: string): CandidateVerdict {
  if (bytesEqual(bytes, source)) {
    return "match";
  }
  // eJudge does not tell participants whether ignore_bom is enabled: treat a BOM-only difference as uncertain.
  if (source.startsWith(BOM) && bytesEqual(bytes, source.slice(BOM.length))) {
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
      consume: ({ bytes, mime, isAttachment }) => {
        const verdict = compareSourceBytes(bytes, source);
        if (verdict !== "other") {
          return verdict;
        }
        if (!isAttachment && mime === "text/html") {
          checkLoginPage(new TextDecoder().decode(bytes));
          throw malformed();
        }
        return "other";
      },
    },
    signal,
  );
}

async function recentRuns(
  api: Client,
  { clock, lost }: SearchContext,
  signal: AbortSignal,
): Promise<readonly ListedCandidate[]> {
  const { problemId: targetProblem } = lost.input;
  const sentAt = performance.now();
  const { runs, serverTime } = await api.json(
    { action: "list-runs-json", params: { prob_id: numericId(targetProblem) } },
    (r) => {
      if (r.server_time === undefined || !Number.isFinite(r.server_time)) {
        throw malformed();
      }
      return { runs: decodeRuns(r.result), serverTime: r.server_time * 1000 };
    },
    signal,
  );
  if (api.clock === undefined) {
    clock.observe({ sentAt, receivedAt: performance.now(), serverTimeMs: serverTime });
  }
  for (const run of runs) {
    lost.rememberRun(run.id);
  }
  const window = clock.startWindow(lost.startedAt);
  if (window === undefined) {
    throw malformed();
  }
  // list-runs timestamps drop sub-second fractions, so a run may be up to a second newer than listedAt.
  return runs
    .filter(
      (r) =>
        r.problemId === targetProblem &&
        r.submittedAt + 1000 > window.earliestStart &&
        !lost.isTaken(r.id),
    )
    .map((r) => ({ id: r.id, listedAt: r.submittedAt }));
}

type TimingCheck =
  | { readonly kind: "fresh"; readonly submittedAt: number }
  | { readonly kind: "other" | "uncertain" };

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

async function readCandidateStatus(
  api: Client,
  { id, clock }: { readonly id: RunId; readonly clock: ServerClock },
  signal: AbortSignal,
): Promise<CandidateRow> {
  const sentAt = performance.now();
  const { run, serverTime } = await api.json(
    { action: "run-status-json", params: { run_id: numericId(id, true) } },
    (r) => ({
      run: decode(candidateStatusSchema, r.result).run,
      serverTime:
        r.server_time !== undefined && Number.isFinite(r.server_time)
          ? r.server_time * 1000
          : undefined,
    }),
    signal,
  );
  if (api.clock === undefined && serverTime !== undefined) {
    clock.observe({ sentAt, receivedAt: performance.now(), serverTimeMs: serverTime });
  }
  return run;
}

async function checkCandidate(
  api: Client,
  { candidate, clock, lost }: SearchContext & { readonly candidate: ListedCandidate },
  signal: AbortSignal,
): Promise<CandidateVerdict> {
  const run = await readCandidateStatus(api, { id: candidate.id, clock }, signal);
  if (runId(String(run.run_id)) !== candidate.id) {
    return "uncertain";
  }
  lost.rememberRun(candidate.id);
  const window = clock.startWindow(lost.startedAt);
  if (window === undefined) {
    return "uncertain";
  }
  const timing = checkCandidateMetadata(run, { candidate, input: lost.input, window });
  if (timing.kind !== "fresh") {
    return timing.kind;
  }
  const sourceVerdict = await checkSource(
    api,
    { id: candidate.id, source: lost.input.source },
    signal,
  );
  if (sourceVerdict !== "match") {
    return sourceVerdict;
  }
  // latestStart - 1000 > trueStart - 1000 regardless of response delivery delay.
  return timing.submittedAt >= Math.max(window.earliestStart, window.latestStart - 1000)
    ? "match"
    : "uncertain";
}

async function look(api: Client, context: SearchContext, signal: AbortSignal): Promise<Recovery> {
  const candidates = await recentRuns(api, context, signal);
  if (candidates.length > MAX_CANDIDATES) {
    return UNKNOWN;
  }
  const matches: RunId[] = [];
  for (const candidate of candidates) {
    const verdict = await checkCandidate(api, { ...context, candidate }, signal);
    if (verdict === "uncertain") {
      return UNKNOWN;
    }
    if (verdict === "match") {
      matches.push(candidate.id);
      if (matches.length > 1) {
        return UNKNOWN;
      }
    }
  }
  const [matchedId] = matches;
  if (matchedId === undefined) {
    return ABSENT;
  }
  return context.lost.claim(matchedId) ? { kind: "found", runId: matchedId } : UNKNOWN;
}

/** One look at the run list, returning a settled outcome or a retry instruction. */
async function attempt(api: Client, context: SearchContext, signal: AbortSignal): Promise<Step> {
  try {
    return await look(api, context, signal);
  } catch (error) {
    if (error === BUDGET_EXHAUSTED || !isProviderError(error) || !error.retryable) {
      return UNKNOWN;
    }
    return error.retryAt === undefined
      ? { kind: "retry" }
      : { kind: "retry", retryAt: error.retryAt };
  }
}

function waitWithinBudget(
  pauseMs: number,
  retryAt: number | undefined,
  deadlineAt: number,
): number | undefined {
  const retryWaitMs = retryAt === undefined ? 0 : Math.max(0, retryAt - Date.now());
  const waitMs = Math.max(pauseMs, retryWaitMs);
  return waitMs > 0 && waitMs >= deadlineAt - performance.now() ? undefined : waitMs;
}

/**
Looks for the run a submission created when its receipt was lost. It only reads, and never sends the
solution again. A failed search is not an error of its own: the caller still holds the original one.
*/
export async function recoverSubmission(
  api: Client,
  lost: LostSubmission,
  signal?: AbortSignal,
): Promise<Recovery> {
  const reads = limited(api);
  const context: SearchContext = { clock: reads.clock ?? serverClock(), lost };
  const deadlineAt = performance.now() + TIME_LIMIT_MS;
  const deadline = AbortSignal.timeout(TIME_LIMIT_MS);
  const active = signal === undefined ? deadline : AbortSignal.any([signal, deadline]);
  let retryAt = lost.initialRetryAt;
  let result: Recovery = UNKNOWN;
  for (const pauseMs of PAUSES_MS) {
    const waitMs = waitWithinBudget(pauseMs, retryAt, deadlineAt);
    if (waitMs === undefined) {
      break;
    }
    await pause(waitMs, active);
    checkAborted(signal);
    if (active.aborted) {
      break;
    }
    const step = await attempt(reads, context, active);
    checkAborted(signal);
    if (step.kind === "found" || step.kind === "unknown") {
      return step;
    }
    result = step.kind === "absent" ? step : UNKNOWN;
    retryAt = step.kind === "retry" ? step.retryAt : undefined;
    if ((step.kind === "absent" && lost.isRejected) || active.aborted) {
      break;
    }
  }
  return result;
}
