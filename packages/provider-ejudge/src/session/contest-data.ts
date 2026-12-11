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
import { malformed, numericId } from "../client/validation.ts";
import { type ContestFlags, decodeContest, decodeContestFlags } from "../decode/contest.ts";
import { decodeProblem, type ProblemResult } from "../decode/problem.ts";
import { customRun } from "./submissions.ts";

type Data = Pick<ContestSession, "problem" | "status"> & {
  readonly startedAt: number | undefined;
  readonly initialPhase: ContestStatus["phase"];
  readonly standingsStatus: (
    signal?: AbortSignal,
  ) => Promise<{ status: ContestStatus; flags: ContestFlags }>;
  readonly deadlines: ContestSession["deadlines"];
  readonly customRun: ContestSession["customRun"];
  readonly languages: () => readonly Language[];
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

async function collect(
  ids: readonly ProblemId[],
  isAvailable: (id: ProblemId) => Promise<boolean>,
  requiresResponse = false,
): Promise<ProblemId[]> {
  const available: ProblemId[] = [];
  let failed = 0;
  // Bound concurrency even when the judge publishes a large problem set.
  for (let start = 0; start < ids.length; start += 3) {
    const batch = ids.slice(start, start + 3);
    const results = await Promise.allSettled(
      batch.map(async (id) => ((await isAvailable(id)) ? id : undefined)),
    );
    for (const result of results) {
      if (result.status === "rejected") {
        failed++;
        checkDiscoveryError(result.reason, requiresResponse && failed === ids.length);
      } else if (result.value !== undefined) {
        available.push(result.value);
      }
    }
  }
  return available;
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

function hasSameProblems(previous: ContestStatus, next: ContestStatus): boolean {
  return (
    previous.phase === next.phase &&
    previous.problems.length === next.problems.length &&
    previous.problems.every(({ id }, index) => id === next.problems[index]?.id)
  );
}

function problemReader(api: Client, notes: Map<ProblemId, DeadlineNote[]>, observe: Observe) {
  return async (contest: ContestStatus, id: ProblemId, s?: AbortSignal) => {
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

function contestReader(api: Client, ref: ContestRef) {
  return async (s?: AbortSignal) =>
    await api.json(
      { action: "contest-status-json" },
      (r) => ({ status: decodeContest(ref, r), flags: decodeContestFlags(r) }),
      s,
    );
}

export async function contestData(
  api: Client,
  context: { ref: ContestRef; observe: Observe },
  signal?: AbortSignal,
): Promise<Data> {
  const notes = new Map<ProblemId, DeadlineNote[]>();
  const fetchStatus = contestReader(api, context.ref);
  const readProblem = problemReader(api, notes, context.observe);
  const discover = async (contest: ContestStatus, s?: AbortSignal) => {
    const ids = await collect(
      contest.problems.map((p) => p.id),
      async (id) => {
        const problem = await readProblem(contest, id, s);
        return problem.submittable;
      },
    );
    return new Set(await collect(ids, async (id) => await hasCustomRunForm(api, id, s)));
  };

  const initial = await fetchStatus(signal);
  let current = initial.status;
  let custom = await discover(current, signal);
  const feature = customRun(api, (id) => custom.has(id));
  const visibleNotes = () => current.problems.flatMap(({ id }) => notes.get(id) ?? []);
  const load = async (s?: AbortSignal): Promise<readonly DeadlineNote[]> => {
    const contest = current;
    await collect(
      contest.problems.map((p) => p.id),
      async (id) => {
        await readProblem(contest, id, s);
        return true;
      },
      true,
    );
    return visibleNotes();
  };
  return {
    status: async (s) => {
      const { status: next } = await fetchStatus(s);
      if (!hasSameProblems(current, next)) {
        custom = await discover(next, s);
      }
      current = next;
      return current;
    },
    problem: async (id, s) => await readProblem(current, id, s),
    get deadlines() {
      return visibleNotes().length > 0 ? { load } : undefined;
    },
    get customRun() {
      return custom.size > 0 ? feature : undefined;
    },
    languages: () => current.languages,
    startedAt: initial.flags.startedAt,
    initialPhase: current.phase,
    standingsStatus: fetchStatus,
  };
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
