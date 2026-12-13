import {
  type ContestRef,
  type ContestSession,
  type ContestStatus,
  type DeadlineNote,
  isProviderError,
  type Language,
  type ProblemId,
  type ProblemSummary,
  type RetryCatalogStatus,
  withProblemResult,
} from "@better-judge/contract";

import type { Client } from "../client/ejudge-client.ts";
import type { Observe } from "../profile/instance-profile.ts";

import { checkAborted } from "../client/retry-policy.ts";
import { malformed, numericId } from "../client/validation.ts";
import { type ContestFlags, decodeContest, decodeContestFlags } from "../decode/contest.ts";
import { decodeProblem, type ProblemResult } from "../decode/problem.ts";

type Data = Pick<ContestSession, "problem" | "status"> & {
  readonly catalogStatus: ContestSession["status"];
  readonly readCatalogStatus: NonNullable<ContestSession["readCatalogStatus"]>;
  readonly current: () => ContestState;
  readonly standingsStatus: (signal?: AbortSignal) => Promise<ContestState>;
  readonly deadlines: ContestSession["deadlines"];
  readonly languages: () => readonly Language[];
  readonly refreshProblemCapabilities: ContestSession["status"];
};

// Discovery tolerates local failures. Direct reads still report the judge's error.
export function checkDiscoveryError(error: unknown, isTotalFailure = false): void {
  if (
    isTotalFailure ||
    !isProviderError(error) ||
    error.kind === "sessionExpired" ||
    error.cause === "password change required"
  ) {
    throw error;
  }
}

async function forEachProblem(
  ids: readonly ProblemId[],
  read: (id: ProblemId) => Promise<void>,
  requiresResponse = false,
): Promise<void> {
  let failed = 0;
  // Bound concurrency even when the judge publishes a large problem set.
  for (let start = 0; start < ids.length; start += 3) {
    const batch = ids.slice(start, start + 3);
    const results = await Promise.allSettled(
      batch.map(async (id) => {
        await read(id);
      }),
    );
    for (const result of results) {
      if (result.status !== "rejected") {
        continue;
      }
      failed++;
      checkDiscoveryError(result.reason, requiresResponse && failed === ids.length);
    }
  }
}

function recordDeadlines(
  notes: Map<ProblemId, DeadlineNote[]>,
  result: ProblemResult,
  observe: Observe,
) {
  const id = result.details.id;
  // eJudge only publishes the next soft deadline, never the previous tiers.
  const history = (notes.get(id) ?? []).filter((n) => n.blocksSubmission !== true);
  for (const note of result.notes) {
    if (note.blocksSubmission !== true) {
      observe("softDeadlines", "yes");
      if (history.some((old) => old.at === note.at && old.blocksSubmission !== true)) {
        continue;
      }
    }
    history.push(note);
  }
  notes.set(id, history);
}

type ContestState = { status: ContestStatus; flags: ContestFlags };

type Snapshot = ContestState & {
  notes: Map<ProblemId, DeadlineNote[]>;

  results: Map<ProblemId, ProblemSummary>;
  retry: Set<ProblemId>;
  expiresAt: number;
};

function visibleNotes({ status: contest, notes }: Snapshot): DeadlineNote[] {
  return contest.problems.flatMap(({ id }) => notes.get(id) ?? []);
}

function problemReader(api: Client, observe: Observe) {
  return async ({ status: contest, notes, results }: Snapshot, id: ProblemId, s?: AbortSignal) => {
    const result = await api.json(
      { action: "problem-status-json", params: { problem: numericId(id) } },
      (r) =>
        decodeProblem(
          r.result,
          contest.languages.map((language) => language.id),
        ),
      s,
    );
    if (result.details.id !== id) {
      throw malformed();
    }
    recordDeadlines(notes, result, observe);
    results.set(id, result.details);
    return result.details;
  };
}

function contestReader(api: Client, ref: ContestRef) {
  return async (s?: AbortSignal, shouldUseSingleAttempt?: true) =>
    await api.json(
      {
        action: "contest-status-json",
        ...(shouldUseSingleAttempt === true && { shouldUseSingleAttempt }),
      },
      (r) => ({ status: decodeContest(ref, r), flags: decodeContestFlags(r) }),
      s,
    );
}

// Only reuse complete observations across a burst of reads. A contest with
// unknown phase cannot reliably signal a transition.
const discoveryTtlMs = 5000;

function hasCrossedDeadline(previous: Snapshot, now: number | undefined): boolean {
  const before = previous.status.serverTime;
  return (
    before !== undefined &&
    now !== undefined &&
    visibleNotes(previous).some(({ at }) => before < at && at <= now)
  );
}

function canReuse(previous: Snapshot, next: ContestStatus): boolean {
  const { status: contest, expiresAt } = previous;
  return (
    performance.now() < expiresAt &&
    !hasCrossedDeadline(previous, next.serverTime) &&
    next.phase !== undefined &&
    next.phase === contest.phase &&
    next.startsAt === contest.startsAt &&
    next.endsAt === contest.endsAt &&
    next.problems.length === contest.problems.length &&
    next.problems.every(({ id }, index) => id === contest.problems[index]?.id)
  );
}

// Submittability is not part of contest-status-json.
// Stage each refresh separately so late responses cannot modify the live snapshot.
function discovery(readProblem: ReturnType<typeof problemReader>) {
  return async (state: ContestState, previous?: Snapshot, signal?: AbortSignal) => {
    const { status: contest } = state;
    const isFresh = previous !== undefined && canReuse(previous, contest);
    const snapshot: Snapshot = {
      ...state,
      notes: new Map(previous?.notes),
      results: new Map(isFresh ? previous.results : []),
      retry: new Set(),
      expiresAt: isFresh ? previous.expiresAt : 0,
    };
    await forEachProblem(
      isFresh ? [...previous.retry] : contest.problems.map((p) => p.id),
      async (id) => {
        try {
          await readProblem(snapshot, id, signal);
        } catch (error) {
          snapshot.retry.add(id);
          throw error;
        }
      },
    );
    if (!isFresh) {
      snapshot.expiresAt = performance.now() + discoveryTtlMs;
    }
    // Discovery already read each problem. Reuse those results for the whole sidebar.
    const problems = contest.problems.map((item) => {
      const result = snapshot.results.get(item.id);
      return result === undefined ? item : withProblemResult(item, result);
    });
    return { ...snapshot, status: { ...contest, problems } };
  };
}

const deadlineLoader =
  (readProblem: ReturnType<typeof problemReader>, snapshot: Snapshot) =>
  async (s?: AbortSignal): Promise<readonly DeadlineNote[]> => {
    await forEachProblem(
      snapshot.status.problems.map((p) => p.id),
      async (id) => {
        await readProblem(snapshot, id, s);
      },
      true,
    );
    return visibleNotes(snapshot);
  };

const readSummary = async (
  read: ReturnType<typeof contestReader>,
  signal?: AbortSignal,
  shouldUseSingleAttempt?: true,
): Promise<ContestStatus> => {
  const { status } = await read(signal, shouldUseSingleAttempt);
  return status;
};

const catalogStatusReads = (
  read: ReturnType<typeof contestReader>,
  takeInitial: () => ContestStatus | undefined,
): Pick<Data, "catalogStatus" | "readCatalogStatus"> => ({
  catalogStatus: async (signal, singleAttempt) => {
    checkAborted(signal);
    return takeInitial() ?? (await readSummary(read, signal, singleAttempt));
  },
  readCatalogStatus: async (retry, signal) => {
    checkAborted(signal);
    return (
      takeInitial() ?? (await retry(async () => await readSummary(read, signal, true), signal))
    );
  },
});

const readInitialStatus = async (
  read: ReturnType<typeof contestReader>,
  retry: RetryCatalogStatus | undefined,
  signal?: AbortSignal,
) =>
  retry === undefined
    ? await read(signal)
    : await retry(async () => await read(signal, true), signal);

const updateStatus =
  (discover: ReturnType<typeof discovery>, isDeferred: boolean) =>
  async (next: ContestState, previous: Snapshot, signal?: AbortSignal): Promise<Snapshot> =>
    isDeferred ? { ...previous, ...next } : await discover(next, previous, signal);

const standingsReader =
  (
    fetchStatus: ReturnType<typeof contestReader>,
    readResults: () => ReadonlyMap<ProblemId, ProblemSummary>,
  ): Data["standingsStatus"] =>
  async (signal) => {
    const { status, flags } = await fetchStatus(signal);
    const results = readResults();
    const problems = status.problems.map((problem) => {
      const result = results.get(problem.id);
      const maximum = result?.fullScore;
      return maximum !== undefined && maximum > 0 && result?.shortName === problem.shortName
        ? { ...problem, fullScore: maximum }
        : problem;
    });
    return { status: { ...status, problems }, flags };
  };

type Context = {
  ref: ContestRef;
  observe: Observe;
  shouldDeferDiscovery?: boolean;
  retryCatalogStatus?: RetryCatalogStatus;
};

export async function contestData(
  api: Client,
  context: Context,
  signal?: AbortSignal,
): Promise<Data> {
  const fetchStatus = contestReader(api, context.ref);
  const readProblem = problemReader(api, context.observe);
  const discover = discovery(readProblem);
  const update = updateStatus(discover, context.shouldDeferDiscovery === true);
  const initial = await readInitialStatus(fetchStatus, context.retryCatalogStatus, signal);
  let current: Snapshot =
    context.shouldDeferDiscovery === true
      ? { ...initial, notes: new Map(), results: new Map(), retry: new Set(), expiresAt: 0 }
      : await discover(initial, undefined, signal);
  let initialSummary: ContestStatus | undefined = initial.status;
  let requested = 0;
  let installed = 0;
  let refreshRequested = 0;

  const data: Data = {
    ...catalogStatusReads(fetchStatus, () => {
      const summary = initialSummary;
      initialSummary = undefined;
      return summary;
    }),
    refreshProblemCapabilities: async (s) => {
      // Only a discovery started by this request or a newer one can satisfy it.
      refreshRequested = requested + 1;
      initialSummary = undefined;
      return await data.status(s);
    },
    status: async (s, shouldUseSingleAttempt) => {
      if (initialSummary !== undefined && context.shouldDeferDiscovery === true) {
        return await data.catalogStatus(s, shouldUseSingleAttempt);
      }
      initialSummary = undefined;
      const request = ++requested;
      const next = await fetchStatus(s, shouldUseSingleAttempt);
      if (request > installed) {
        const previous = installed < refreshRequested ? { ...current, expiresAt: 0 } : current;
        const snapshot = await update(next, previous, s);
        checkAborted(s);
        if (request > installed) {
          installed = request;
          current = snapshot;
        }
      }
      return current.status;
    },
    problem: async (id, s) => await readProblem(current, id, s),
    get deadlines() {
      return visibleNotes(current).length > 0
        ? { load: deadlineLoader(readProblem, current) }
        : undefined;
    },
    languages: () => current.status.languages,
    current: () => current,
    standingsStatus: standingsReader(fetchStatus, () => current.results),
  };
  return data;
}
