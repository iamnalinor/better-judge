import {
  type ContestRef,
  type ContestSession,
  type ContestStatus,
  type DeadlineNote,
  type ProblemId,
  type ProblemSummary,
  type RetryCatalogStatus,
  type SummaryRequest,
  withProblemResult,
} from "@better-judge/contract";

import type { Client } from "../client/ejudge-client.ts";

import { checkAborted } from "../client/retry-policy.ts";
import { type ContestFlags, decodeContest, decodeContestFlags } from "../decode/contest.ts";

/** The judge's answer to one read of the contest status. */
export type ContestState = { status: ContestStatus; flags: ContestFlags };

export type Snapshot = ContestState & {
  notes: Map<ProblemId, DeadlineNote[]>;
  results: Map<ProblemId, ProblemSummary>;
  retry: Set<ProblemId>;
  expiresAt: number;
};

/** Problem results and deadlines for a freshly read status. */
export type Discovery = (
  state: ContestState,
  previous?: Snapshot,
  signal?: AbortSignal,
) => Promise<Snapshot>;

type StatusReader = (signal?: AbortSignal, shouldUseSingleAttempt?: true) => Promise<ContestState>;

export const contestReader = (api: Client, ref: ContestRef): StatusReader => {
  return async (s?: AbortSignal, shouldUseSingleAttempt?: true) =>
    await api.json(
      {
        action: "contest-status-json",
        ...(shouldUseSingleAttempt === true && { shouldRetryRead: false as const }),
      },
      (r) => ({ status: decodeContest(ref, r), flags: decodeContestFlags(r) }),
      s,
    );
};

/** One attempt under the caller's rule; without a rule the transport's own retries stand. */
const readOnce = async <T>(
  read: (shouldUseSingleAttempt?: true) => Promise<T>,
  retry: RetryCatalogStatus | undefined,
  signal?: AbortSignal,
): Promise<T> =>
  retry === undefined ? await read() : await retry(async () => await read(true), signal);

/** The contest summary, read in one attempt under the catalog's rule. */
const readSummary = async (
  read: StatusReader,
  summary: SummaryRequest,
  signal?: AbortSignal,
): Promise<ContestStatus> => {
  checkAborted(signal);
  const state = await readOnce(async (single) => await read(signal, single), summary.retry, signal);
  return state.status;
};

export type StatusReads = {
  readonly current: () => Snapshot;
  readonly forgetResults: () => void;
  readonly refreshProblemCapabilities: ContestSession["status"];
  readonly status: ContestSession["status"];
};

type StatusSource = {
  readonly read: StatusReader;
  readonly discover: Discovery;
  readonly isDeferred: boolean;
};

/** Reads the status at opening, then serves it: a full read with every problem's result, or the catalog's summary. */
export const openStatus = async (
  source: StatusSource,
  retry: RetryCatalogStatus | undefined,
  signal?: AbortSignal,
): Promise<StatusReads> => {
  const initial = await readOnce(
    async (single) => await source.read(signal, single),
    retry,
    signal,
  );
  const opened: Snapshot = source.isDeferred
    ? { ...initial, notes: new Map(), results: new Map(), retry: new Set(), expiresAt: 0 }
    : await source.discover(initial, undefined, signal);
  // Deferred discovery keeps what opening read for the first caller of the status.
  const opening = openingSummary(source.isDeferred ? initial.status : undefined);
  const full = fullStatusReader(source, opened);
  const reads: StatusReads = {
    current: full.current,
    forgetResults: full.forgetResults,
    refreshProblemCapabilities: async (request) => {
      opening.clear();
      full.forgetResults();
      return await reads.status(request);
    },
    status: async (request) => {
      const awaited = opening.take();
      if (awaited !== undefined) {
        checkAborted(request?.signal);
        return awaited;
      }
      const { signal: s, summary } = request ?? {};
      return summary === undefined
        ? await full.read(s)
        : await readSummary(source.read, summary, s);
    },
  };
  return reads;
};

/** What opening read, kept for the first caller of the status. Nothing is kept unless discovery is deferred. */
function openingSummary(summary: ContestStatus | undefined) {
  let pending = summary;
  return {
    clear: () => {
      pending = undefined;
    },
    take: (): ContestStatus | undefined => {
      const taken = pending;
      pending = undefined;
      return taken;
    },
  };
}

/** Full reads in the order they were requested; each installs its own discovery. */
function fullStatusReader(source: StatusSource, initial: Snapshot) {
  let current = initial;
  let requested = 0;
  let installed = 0;
  let refreshRequested = 0;
  return {
    current: () => current,
    // Only a discovery started by this request or a newer one can satisfy a refresh.
    forgetResults: () => {
      refreshRequested = requested + 1;
    },
    read: async (signal?: AbortSignal): Promise<ContestStatus> => {
      const request = ++requested;
      const next = await source.read(signal);
      if (request > installed) {
        const previous: Snapshot =
          installed < refreshRequested
            ? { ...current, expiresAt: 0, results: new Map<ProblemId, ProblemSummary>() }
            : current;
        // A session that defers discovery preserves any already-loaded problem results across refreshes.
        const snapshot = source.isDeferred
          ? {
              ...previous,
              ...next,
              status: {
                ...next.status,
                problems: next.status.problems.map((item) => {
                  const result = previous.results.get(item.id);
                  return result === undefined ? item : withProblemResult(item, result);
                }),
              },
            }
          : await source.discover(next, previous, signal);
        checkAborted(signal);
        if (request > installed) {
          installed = request;
          current = snapshot;
        }
      }
      return current.status;
    },
  };
}
