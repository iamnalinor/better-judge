import { z } from "zod";

import {
  type ContestSession,
  isProviderError,
  type ProblemId,
  type RunId,
  runId,
  type RunSummary,
  type SubmitInput,
  type SubmitReceipt,
} from "@better-judge/contract";

import type { Client } from "../client/ejudge-client.ts";

import { decode, numericId } from "../client/validation.ts";
import { decodeRuns } from "../decode/runs.ts";
import { type LostSubmission, recoverSubmission, type Recovery } from "./submit-recovery.ts";

const receiptSchema = z.object({ run_id: z.int().nonnegative() }).loose();
const BOM = "\u{FEFF}";

const withoutBom = (source: string): string =>
  source.startsWith(BOM) ? source.slice(BOM.length) : source;

const isSameInput = (a: SubmitInput, b: SubmitInput): boolean =>
  a.problemId === b.problemId &&
  a.languageId === b.languageId &&
  withoutBom(a.source) === withoutBom(b.source);

function form(input: SubmitInput): FormData {
  const body = new FormData();
  body.set("prob_id", numericId(input.problemId));
  body.set("lang_id", numericId(input.languageId));
  body.set("file", new Blob([input.source], { type: "text/plain" }), "solution");
  return body;
}

const DUPLICATE_NOTES = {
  absent: "Такое же решение уже отправлено раньше, повторная посылка не создана",
  unknown: "Такое же решение уже есть на сервере. Проверь список посылок.",
};

const DUPLICATE = "ERR_DUPLICATE_SUBMIT";
/**
Rejections that a repeat can get although the first copy created a run. eJudge checks all of them
before it looks for a duplicate. The first copy can use up the last attempt or the quota, and the
deadline or the end of the contest can fall between the copies.
*/
const REPEAT_REJECTIONS: ReadonlySet<string | undefined> = new Set([
  "ERR_CONTEST_ALREADY_FINISHED",
  "ERR_RUN_QUOTA_EXCEEDED",
  "ERR_PROB_DEADLINE_EXPIRED",
  "ERR_PROB_TOO_MANY_ATTEMPTS",
  DUPLICATE,
]);

type InFlight = {
  readonly input: SubmitInput;
  readonly peers: Set<InFlight>;
};

type RecoveryOutcome =
  | { readonly kind: "found"; readonly receipt: SubmitReceipt }
  | { readonly kind: "rejected"; readonly confirmedAbsent: boolean; readonly error: unknown };

type Tracker = {
  readonly start: (input: SubmitInput) => InFlight;
  readonly detach: (entry: InFlight) => void;
  readonly leaveUnresolved: (entry: InFlight) => void;
};

/**
A browser can repeat a POST after the server has read it. The page then sees only a rejection of the
repeat or a network error, although the first copy created a run.
*/
async function tryRecover(
  api: Client,
  {
    failure,
    ...attempt
  }: Omit<LostSubmission, "initialRetryAt" | "isRejected"> & { readonly failure: unknown },
  signal?: AbortSignal,
): Promise<RecoveryOutcome> {
  if (!isProviderError(failure)) {
    return { kind: "rejected", confirmedAbsent: false, error: failure };
  }
  const isRejected = REPEAT_REJECTIONS.has(failure.code);
  if (!isRejected && failure.kind !== "submitOutcomeUnknown") {
    return { kind: "rejected", confirmedAbsent: true, error: failure };
  }
  const recovery: Recovery = await recoverSubmission(
    api,
    {
      ...attempt,
      isRejected,
      ...(failure.retryAt !== undefined && { initialRetryAt: failure.retryAt }),
    },
    signal,
  );
  if (recovery.kind === "found") {
    return { kind: "found", receipt: { runId: recovery.runId } };
  }
  const error =
    failure.code === DUPLICATE
      ? Object.assign(failure, { userMessage: DUPLICATE_NOTES[recovery.kind] })
      : failure;
  return { kind: "rejected", confirmedAbsent: recovery.kind === "absent", error };
}

function createAttemptTracker(): Tracker {
  const inFlight = new Set<InFlight>();
  return {
    start: (input) => {
      const entry: InFlight = { input, peers: new Set() };
      for (const active of inFlight) {
        if (!isSameInput(active.input, input)) {
          continue;
        }
        active.peers.add(entry);
        entry.peers.add(active);
      }
      inFlight.add(entry);
      return entry;
    },
    detach: (entry) => {
      inFlight.delete(entry);
      for (const peer of entry.peers) {
        peer.peers.delete(entry);
      }
    },
    leaveUnresolved: (entry) => {
      inFlight.delete(entry);
    },
  };
}

/** Must be called before the submission is sent: runs known at that moment cannot belong to it. */
function runOwnership(
  entry: InFlight,
  { knownRuns, returned }: { readonly knownRuns: Set<RunId>; readonly returned: Set<RunId> },
): Pick<LostSubmission, "claim" | "isTaken" | "rememberRun"> {
  const before = new Set(knownRuns);
  const isTaken = (id: RunId): boolean => before.has(id) || returned.has(id);
  return {
    isTaken,
    rememberRun: (id) => {
      knownRuns.add(id);
    },
    claim: (id) => {
      if (isTaken(id) || entry.peers.size > 0) {
        return false;
      }
      returned.add(id);
      knownRuns.add(id);
      return true;
    },
  };
}

async function handleSubmitFailure(
  api: Client,
  {
    entry,
    tracker,
    attempt,
  }: {
    readonly entry: InFlight;
    readonly tracker: Tracker;
    readonly attempt: Omit<LostSubmission, "initialRetryAt" | "isRejected"> & {
      readonly failure: unknown;
    };
  },
  signal?: AbortSignal,
): Promise<SubmitReceipt> {
  let outcome: RecoveryOutcome;
  try {
    outcome = await tryRecover(api, attempt, signal);
  } catch (recoveryError) {
    tracker.leaveUnresolved(entry);
    throw recoveryError;
  }
  if (outcome.kind === "found") {
    tracker.detach(entry);
    return outcome.receipt;
  }
  if (outcome.confirmedAbsent) {
    tracker.detach(entry);
  } else {
    tracker.leaveUnresolved(entry);
  }
  throw outcome.error;
}

export function submissions(
  api: Client,
  onSubmit?: () => void,
  knownRuns: Set<RunId> = new Set<RunId>(),
): Pick<ContestSession, "runs" | "submit"> {
  const returned = new Set<RunId>();
  const tracker = createAttemptTracker();
  return {
    submit: async (input, signal) => {
      const params = form(input);
      const entry = tracker.start(input);
      const ownership = runOwnership(entry, { knownRuns, returned });
      const startedAt = performance.now();
      let receipt: SubmitReceipt;
      try {
        receipt = await api.json(
          { action: "submit-run", params },
          (r) => ({
            runId: runId(String(decode(receiptSchema, r.result).run_id)),
          }),
          signal,
        );
        returned.add(receipt.runId);
        knownRuns.add(receipt.runId);
        tracker.detach(entry);
      } catch (error) {
        receipt = await handleSubmitFailure(
          api,
          { entry, tracker, attempt: { failure: error, input, startedAt, ...ownership } },
          signal,
        );
      }
      onSubmit?.();
      return receipt;
    },
    runs: async (filter, signal) => {
      const runs = await api.json(
        {
          action: "list-runs-json",
          params: filter.problemId === undefined ? {} : { prob_id: numericId(filter.problemId) },
        },
        (r) => decodeRuns(r.result),
        signal,
      );
      for (const run of runs) {
        knownRuns.add(run.id);
      }
      return runs;
    },
  };
}

export async function reconcileSubmit(
  session: Pick<ContestSession, "runs">,
  window: { readonly problemId: ProblemId; readonly from: number; readonly to: number },
  signal?: AbortSignal,
): Promise<readonly RunSummary[]> {
  const runs = await session.runs({ problemId: window.problemId }, signal);
  // list-runs timestamps have only second precision.
  return runs.filter(
    (r) =>
      r.problemId === window.problemId &&
      r.submittedAt >= Math.floor(window.from / 1000) * 1000 &&
      r.submittedAt <= window.to,
  );
}
