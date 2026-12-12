import {
  type ContestRef,
  type ContestSession,
  type ContestStatus,
  type DeadlineNote,
  isProviderError,
  type Language,
  type ProblemId,
} from "@better-judge/contract";

import type { Observe } from "../profile/instance-profile.ts";

import { checkStatus, type Client, jsonReply } from "../client/ejudge-client.ts";
import { checkLoginPage } from "../client/envelope.ts";
import { inertHtml } from "../client/inert-html.ts";
import { checkAborted } from "../client/retry-policy.ts";
import { malformed, numericId } from "../client/validation.ts";
import { decodeContest } from "../decode/contest.ts";
import { decodeProblem, type ProblemResult } from "../decode/problem.ts";
import { customRun } from "./submissions.ts";

type Data = Pick<ContestSession, "problem" | "status"> & {
  readonly deadlines: ContestSession["deadlines"];
  readonly customRun: ContestSession["customRun"];
  readonly languages: () => readonly Language[];
  readonly refreshProblemCapabilities: ContestSession["status"];
};

// A problem can be listed before the participant has a variant. Only discovery
// tolerates local failures; opening that problem still reports the original error.
function checkDiscoveryError(error: unknown, isTotalFailure: boolean): void {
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

type Snapshot = {
  contest: ContestStatus;
  notes: Map<ProblemId, DeadlineNote[]>;
  custom: Set<ProblemId>;
  retry: Set<ProblemId>;
  expiresAt: number;
};

function visibleNotes({ contest, notes }: Snapshot): DeadlineNote[] {
  return contest.problems.flatMap(({ id }) => notes.get(id) ?? []);
}

function problemReader(api: Client, observe: Observe) {
  return async ({ contest, notes }: Snapshot, id: ProblemId, s?: AbortSignal) => {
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
    return result.details;
  };
}

function isTemporaryFailure(error: unknown): boolean {
  return (
    isProviderError(error) &&
    (error.retryable ||
      error.kind === "rateLimited" ||
      (error.kind === "protocol" && error.cause === "http response"))
  );
}

// Only reuse complete observations across a burst of reads. A contest with
// unknown phase cannot reliably signal a transition.
const discoveryTtlMs = 5000;

function hasCrossedDeadline(previous: Snapshot, now: number | undefined): boolean {
  const before = previous.contest.serverTime;
  return (
    before !== undefined &&
    now !== undefined &&
    visibleNotes(previous).some(({ at }) => before < at && at <= now)
  );
}

function canReuse(previous: Snapshot, next: ContestStatus): boolean {
  const { contest, expiresAt } = previous;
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

// Neither submittability nor custom input is part of contest-status-json.
// Stage each refresh separately so late responses cannot modify the live snapshot.
function discovery(api: Client, readProblem: ReturnType<typeof problemReader>) {
  return async (contest: ContestStatus, previous?: Snapshot, signal?: AbortSignal) => {
    const isFresh = previous !== undefined && canReuse(previous, contest);
    const snapshot: Snapshot = {
      contest,
      notes: new Map(previous?.notes),
      custom: new Set(isFresh ? previous.custom : []),
      retry: new Set(),
      expiresAt: isFresh ? previous.expiresAt : 0,
    };
    await forEachProblem(
      isFresh ? [...previous.retry] : contest.problems.map((p) => p.id),
      async (id) => {
        try {
          snapshot.custom.delete(id);
          const problem = await readProblem(snapshot, id, signal);
          if (problem.submittable && (await hasCustomRunForm(api, id, signal))) {
            snapshot.custom.add(id);
          }
        } catch (error) {
          snapshot.retry.add(id);
          if (
            previous !== undefined &&
            previous.contest.phase === contest.phase &&
            previous.custom.has(id) &&
            isTemporaryFailure(error)
          ) {
            snapshot.custom.add(id);
          }
          throw error;
        }
      },
    );
    if (!isFresh) {
      snapshot.expiresAt = performance.now() + discoveryTtlMs;
    }
    return snapshot;
  };
}

export async function contestData(
  api: Client,
  context: { ref: ContestRef; observe: Observe },
  signal?: AbortSignal,
): Promise<Data> {
  const fetchStatus = async (s?: AbortSignal) =>
    await api.json({ action: "contest-status-json" }, (r) => decodeContest(context.ref, r), s);
  const readProblem = problemReader(api, context.observe);
  const discover = discovery(api, readProblem);
  let current = await discover(await fetchStatus(signal), undefined, signal);
  let requested = 0;
  let installed = 0;
  let refreshRequested = 0;
  const feature = customRun(api, (id) => current.custom.has(id));
  const load = async (s?: AbortSignal): Promise<readonly DeadlineNote[]> => {
    const snapshot = current;
    await forEachProblem(
      snapshot.contest.problems.map((p) => p.id),
      async (id) => {
        await readProblem(snapshot, id, s);
      },
      true,
    );
    return visibleNotes(snapshot);
  };
  const data: Data = {
    refreshProblemCapabilities: async (s) => {
      // Only a discovery started by this request or a newer one can satisfy it.
      refreshRequested = requested + 1;
      return await data.status(s);
    },
    status: async (s) => {
      const request = ++requested;
      const next = await fetchStatus(s);
      if (request > installed) {
        const previous = installed < refreshRequested ? { ...current, expiresAt: 0 } : current;
        const snapshot = await discover(next, previous, s);
        checkAborted(s);
        if (request > installed) {
          installed = request;
          current = snapshot;
        }
      }
      return current.contest;
    },
    problem: async (id, s) => await readProblem(current, id, s),
    get deadlines() {
      return visibleNotes(current).length > 0 ? { load } : undefined;
    },
    get customRun() {
      return current.custom.size > 0 ? feature : undefined;
    },
    languages: () => current.contest.languages,
  };
  return data;
}

async function hasCustomRunForm(
  api: Client,
  id: ProblemId,
  signal?: AbortSignal,
): Promise<boolean> {
  // Both releases expose enable_user_input through the participant submit form.
  return await api.read(
    { action: "view-problem-submit", params: { prob_id: id } },
    async (res) => {
      const body = await res.text();
      if (body.trimStart().startsWith("{")) {
        jsonReply(body, res.status, "view-problem-submit");
      }
      checkStatus(res.status, body);
      checkLoginPage(body);
      return [...inertHtml(body).querySelectorAll("form")].some(
        (form) => form.querySelector("[name=file_input],[name=text_form_input]") !== null,
      );
    },
    signal,
  );
}
