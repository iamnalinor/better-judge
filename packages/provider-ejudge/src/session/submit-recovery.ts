import { isProviderError, type RunId, type SubmitInput } from "@better-judge/contract";

import type { Client } from "../client/ejudge-client.ts";

import { checkLoginPage } from "../client/envelope.ts";
import { checkAborted } from "../client/retry-policy.ts";
import { malformed, numericId } from "../client/validation.ts";
import { decodeRun } from "../decode/run-details.ts";
import { decodeRuns } from "../decode/runs.ts";
import { downloadRun } from "./run-source.ts";

/** Pauses before each look at the run list. A server can finish a submission after the connection drops. */
const PAUSES_MS = [0, 1000, 2000];
const TIME_LIMIT_MS = 10_000;
const MAX_REQUESTS = 10;
const MAX_CANDIDATES = 3;

export type LostSubmission = {
  readonly input: SubmitInput;
  /** `performance.now()` just before the submission was sent. */
  readonly startedAt: number;
  /** The judge named an identical run, so one look at the list settles whether that run is new. */
  readonly isDuplicate: boolean;
  /** Runs that cannot belong to this submission: seen before it or already returned for another one. */
  readonly isTaken: (id: RunId) => boolean;
};
/**
- `found`: exactly one run with this source and language appeared since the submission started.
- `absent`: the list was read and holds no such run.
- `unknown`: the search failed, ran out of its limits or found several such runs.
*/
export type Recovery =
  | { readonly kind: "absent" | "unknown" }
  | { readonly kind: "found"; readonly runId: RunId };

const UNKNOWN: Recovery = { kind: "unknown" };

async function pause(ms: number, signal: AbortSignal): Promise<void> {
  if (ms === 0 || signal.aborted) {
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
      throw malformed();
    }
    left--;
  };
  return {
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

/**
Runs that may have appeared since the submission started, by the server's clock. The browser's clock
only measures the time elapsed, so its offset does not matter.
*/
async function recentRuns(api: Client, lost: LostSubmission, signal: AbortSignal) {
  const { problemId } = lost.input;
  const { runs, serverTime } = await api.json(
    { action: "list-runs-json", params: { prob_id: numericId(problemId) } },
    (r) => {
      if (r.server_time === undefined) {
        throw malformed();
      }
      return { runs: decodeRuns(r.result), serverTime: r.server_time * 1000 };
    },
    signal,
  );
  // server_time drops the fraction of a second, so this bound is never later than the real start.
  const earliest = serverTime - (performance.now() - lost.startedAt);
  return {
    earliest,
    // The list drops it from run times too: such a run may be up to a second newer than it looks.
    ids: runs
      .filter(
        (r) => r.problemId === problemId && r.submittedAt + 1000 > earliest && !lost.isTaken(r.id),
      )
      .map((r) => r.id),
  };
}

const BOM = "\u{FEFF}";

function isSource(bytes: Uint8Array, source: string): boolean {
  // With ignore_bom the judge stores the source without its byte order mark.
  const variants = source.startsWith(BOM) ? [source, source.slice(BOM.length)] : [source];
  return variants.some((text) => {
    const expected = new TextEncoder().encode(text);
    return expected.length === bytes.length && expected.every((byte, i) => byte === bytes[i]);
  });
}

async function hasSource(
  api: Client,
  { id, source }: { readonly id: RunId; readonly source: string },
  signal: AbortSignal,
): Promise<boolean> {
  const isEqual = await downloadRun(
    api,
    {
      id,
      consume: async (res, mime) => {
        // The media type follows the language's configuration. Equal bytes need no other proof.
        const bytes = await res.bytes();
        if (isSource(bytes, source)) {
          return true;
        }
        if (mime === "text/html") {
          checkLoginPage(new TextDecoder().decode(bytes));
        }
        return false;
      },
    },
    signal,
  );
  if (isEqual === undefined) {
    throw malformed();
  }
  return isEqual;
}

async function isSameRun(
  api: Client,
  {
    id,
    input,
    earliest,
  }: { readonly id: RunId; readonly input: SubmitInput; readonly earliest: number },
  signal: AbortSignal,
): Promise<boolean> {
  // The list has neither the language nor the exact time of a run.
  const run = await api.json(
    { action: "run-status-json", params: { run_id: numericId(id, true) } },
    (r) => decodeRun(r.result),
    signal,
  );
  if (run.id !== id) {
    throw malformed();
  }
  return (
    run.problemId === input.problemId &&
    run.languageId === input.languageId &&
    run.submittedAt >= earliest &&
    (await hasSource(api, { id, source: input.source }, signal))
  );
}

async function look(api: Client, lost: LostSubmission, signal: AbortSignal): Promise<Recovery> {
  const { earliest, ids } = await recentRuns(api, lost, signal);
  if (ids.length > MAX_CANDIDATES) {
    return UNKNOWN;
  }
  const matches: RunId[] = [];
  for (const id of ids) {
    if (await isSameRun(api, { id, input: lost.input, earliest }, signal)) {
      matches.push(id);
    }
  }
  const [runId, ...others] = matches;
  if (runId === undefined) {
    return { kind: "absent" };
  }
  return others.length > 0 || lost.isTaken(runId) ? UNKNOWN : { kind: "found", runId };
}

/** One look at the run list, and whether another one could change the answer. */
async function attempt(
  api: Client,
  lost: LostSubmission,
  signal: AbortSignal,
): Promise<{ readonly result: Recovery; readonly isFinal: boolean }> {
  try {
    const result = await look(api, lost, signal);
    return { result, isFinal: result.kind !== "absent" || lost.isDuplicate };
  } catch (error) {
    return { result: UNKNOWN, isFinal: !isProviderError(error) || !error.retryable };
  }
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
  const deadline = AbortSignal.timeout(TIME_LIMIT_MS);
  const active = signal === undefined ? deadline : AbortSignal.any([signal, deadline]);
  let result: Recovery = UNKNOWN;
  for (const ms of PAUSES_MS) {
    await pause(ms, active);
    checkAborted(signal);
    const latest = await attempt(reads, lost, active);
    checkAborted(signal);
    result = latest.result;
    if (latest.isFinal || active.aborted) {
      break;
    }
  }
  return result;
}
