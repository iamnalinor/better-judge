import { isProviderError, type RunId, type SubmitInput } from "@better-judge/contract";

import type { Client } from "../client/ejudge-client.ts";

import { checkAborted } from "../client/retry-policy.ts";
import { malformed, numericId } from "../client/validation.ts";
import { decodeRuns } from "../decode/runs.ts";
import { checkCandidate, type ListedCandidate } from "./recovery-candidate.ts";
import { type ServerClock, serverClock } from "./server-clock.ts";

/** Pauses before each look at the run list. A server can finish a submission after the connection drops. */
const PAUSES_MS = [0, 1000, 2000];
const TIME_LIMIT_MS = 10_000;
const MAX_REQUESTS = 10;
const MAX_CANDIDATES = 3;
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

type Step = Recovery | { readonly kind: "retry"; readonly retryAt: number | undefined };
type SearchContext = { readonly clock: ServerClock; readonly lost: LostSubmission };

const UNKNOWN: Recovery = { kind: "unknown" };
const ABSENT: Recovery = { kind: "absent" };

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

async function look(api: Client, context: SearchContext, signal: AbortSignal): Promise<Recovery> {
  const candidates = await recentRuns(api, context, signal);
  if (candidates.length > MAX_CANDIDATES) {
    return UNKNOWN;
  }
  const { clock, lost } = context;
  let matchedId: RunId | undefined;
  for (const candidate of candidates) {
    const verdict = await checkCandidate(
      api,
      {
        candidate,
        clock,
        input: lost.input,
        startedAt: lost.startedAt,
        rememberRun: lost.rememberRun,
      },
      signal,
    );
    const isSecondMatch = verdict === "match" && matchedId !== undefined;
    if (verdict === "uncertain" || isSecondMatch) {
      return UNKNOWN;
    }
    if (verdict === "match") {
      matchedId = candidate.id;
    }
  }
  if (matchedId === undefined) {
    return ABSENT;
  }
  return lost.claim(matchedId) ? { kind: "found", runId: matchedId } : UNKNOWN;
}

/** One look at the run list, returning a settled outcome or a retry instruction. */
async function attempt(api: Client, context: SearchContext, signal: AbortSignal): Promise<Step> {
  try {
    return await look(api, context, signal);
  } catch (error) {
    return error !== BUDGET_EXHAUSTED && isProviderError(error) && error.retryable
      ? { kind: "retry", retryAt: error.retryAt }
      : UNKNOWN;
  }
}

function searchLimits(signal: AbortSignal | undefined): {
  readonly active: AbortSignal;
  readonly deadlineAt: number;
} {
  const deadline = AbortSignal.timeout(TIME_LIMIT_MS);
  return {
    active: signal === undefined ? deadline : AbortSignal.any([signal, deadline]),
    deadlineAt: performance.now() + TIME_LIMIT_MS,
  };
}

/** Waits before the next look and tells whether there is still time for it. */
async function hasTimeForLook(
  { pauseMs, last, deadlineAt }: { pauseMs: number; last: Step; deadlineAt: number },
  signal: AbortSignal,
): Promise<boolean> {
  const retryAt = last.kind === "retry" ? last.retryAt : undefined;
  const waitMs = Math.max(pauseMs, retryAt === undefined ? 0 : retryAt - Date.now());
  if (waitMs > 0 && waitMs >= deadlineAt - performance.now()) {
    return false;
  }
  await pause(waitMs, signal);
  return !signal.aborted;
}

function isSettled({ kind }: Step, isRejected: boolean): boolean {
  return kind === "found" || kind === "unknown" || (kind === "absent" && isRejected);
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
  const { active, deadlineAt } = searchLimits(signal);
  let last: Step = { kind: "retry", retryAt: lost.initialRetryAt };
  for (const pauseMs of PAUSES_MS) {
    const hasTime = await hasTimeForLook({ pauseMs, last, deadlineAt }, active);
    checkAborted(signal);
    if (!hasTime) {
      break;
    }
    last = await attempt(reads, context, active);
    checkAborted(signal);
    if (isSettled(last, lost.isRejected)) {
      break;
    }
  }
  return last.kind === "retry" ? UNKNOWN : last;
}
