import { isProviderError, type RunId, type SubmitInput } from "@better-judge/contract";

import type { Client } from "../client/ejudge-client.ts";

import { isAbortError } from "../client/retry-policy.ts";
import { malformed, numericId } from "../client/validation.ts";
import { decodeRuns } from "../decode/runs.ts";
import { limited, search } from "./receipt-search.ts";
import { checkCandidate, type ListedCandidate } from "./recovery-candidate.ts";

const MAX_CANDIDATES = 3;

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

const UNKNOWN: Recovery = { kind: "unknown" };
const ABSENT: Recovery = { kind: "absent" };

async function recentRuns(
  api: Client,
  lost: LostSubmission,
  signal: AbortSignal,
): Promise<readonly ListedCandidate[]> {
  const { problemId: targetProblem } = lost.input;
  const runs = await api.json(
    { action: "list-runs-json", params: { prob_id: numericId(targetProblem) } },
    (r) => {
      // Require a sample from this list, even if the session clock already has older samples.
      if (r.server_time === undefined) {
        throw malformed();
      }
      return decodeRuns(r.result);
    },
    signal,
  );
  for (const run of runs) {
    lost.rememberRun(run.id);
  }
  const window = api.clock.startWindow(lost.startedAt);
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

async function look(api: Client, lost: LostSubmission, signal: AbortSignal): Promise<Recovery> {
  const candidates = await recentRuns(api, lost, signal);
  if (candidates.length > MAX_CANDIDATES) {
    return UNKNOWN;
  }
  let matchedId: RunId | undefined;
  for (const candidate of candidates) {
    const verdict = await checkCandidate(
      api,
      { candidate, input: lost.input, startedAt: lost.startedAt },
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
async function attempt(
  api: Client,
  lost: LostSubmission,
  { active, caller }: { readonly active: AbortSignal; readonly caller: AbortSignal | undefined },
): Promise<Step> {
  try {
    return await look(api, lost, active);
  } catch (error) {
    if (caller?.aborted === true && isAbortError(error)) {
      throw error;
    }
    return isProviderError(error) && error.retryable
      ? { kind: "retry", retryAt: error.retryAt }
      : UNKNOWN;
  }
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
  const last = await search<Step>(
    { kind: "retry", retryAt: lost.initialRetryAt },
    {
      attempt: async (active) => await attempt(reads, lost, { active, caller: signal }),
      isSettled: (step) => isSettled(step, lost.isRejected),
      nextRead: (step) => (step.kind === "retry" ? step.retryAt : undefined),
    },
    signal,
  );
  return last.kind === "retry" ? UNKNOWN : last;
}
