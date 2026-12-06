import type {
  ContestRef,
  ContestSession,
  ContestStatus,
  DeadlineNote,
  Language,
  ProblemId,
} from "@better-judge/contract";

import type { Observe } from "../profile/instance-profile.ts";

import { checkStatus, type Client } from "../client/ejudge-client.ts";
import { checkLoginPage, unwrap } from "../client/envelope.ts";
import { inertHtml } from "../client/inert-html.ts";
import { malformed, numericId } from "../client/validation.ts";
import { type ContestFlags, decodeContest, decodeContestFlags } from "../decode/contest.ts";
import { decodeProblem, type ProblemResult } from "../decode/problem.ts";

type Data = Pick<ContestSession, "problem" | "status"> & {
  readonly deadlines: ContestSession["deadlines"];
  readonly hasCustomRun: boolean;
  readonly languages: () => readonly Language[];
  readonly startedAt: number | undefined;
  readonly initialPhase: ContestStatus["phase"];
  readonly standingsStatus: (
    signal?: AbortSignal,
  ) => Promise<{ status: ContestStatus; flags: ContestFlags }>;
};

/** Contest facts fetched once per login: status reader plus the problem/deadline loader. */
function contestReader(api: Client, ref: ContestRef) {
  let lastLanguages: readonly Language[] = [];
  const read = async (
    signal?: AbortSignal,
  ): Promise<{ status: ContestStatus; flags: ContestFlags }> => {
    const { status, flags } = await api.json(
      { action: "contest-status-json" },
      (r) => ({ status: decodeContest(ref, r), flags: decodeContestFlags(r) }),
      signal,
    );
    lastLanguages = status.languages;
    return { status, flags };
  };
  return {
    read,
    languages: () => lastLanguages,
  };
}

/** Problem reader that records deadline notes and reports soft-deadline evidence. */
function problemReader(api: Client, context: { observe: Observe }, contest: ContestStatus) {
  const languages = contest.languages.map((language) => language.id);
  const notes = new Map<ProblemId, DeadlineNote[]>();
  const readProblem = async (id: ProblemId, s?: AbortSignal): Promise<ProblemResult> => {
    const result = await api.json(
      { action: "problem-status-json", params: { problem: numericId(id) } },
      (r) => decodeProblem(r.result, languages),
      s,
    );
    if (result.details.id !== id) {
      throw malformed();
    }
    notes.set(id, result.notes);
    if (result.notes.some((n) => n.blocksSubmission !== true)) {
      context.observe("softDeadlines", "yes");
    }
    return result;
  };

  const load = async (s?: AbortSignal): Promise<readonly DeadlineNote[]> => {
    for (const p of contest.problems) {
      await readProblem(p.id, s);
    }
    return [...notes.values()].flat();
  };
  return { readProblem, load, notes };
}

export async function contestData(
  api: Client,
  context: { ref: ContestRef; observe: Observe },
  signal?: AbortSignal,
): Promise<Data> {
  const reader = contestReader(api, context.ref);
  const { status: contest, flags } = await reader.read(signal);
  const problems = problemReader(api, context, contest);
  await problems.load(signal);
  const hasCustomRun = await hasCustomRunForm(api, contest.problems, signal);

  return {
    status: async (s) => {
      const current = await reader.read(s);
      return current.status;
    },
    standingsStatus: reader.read,
    problem: async (id, s) => {
      const result = await problems.readProblem(id, s);
      return result.details;
    },
    get deadlines() {
      return [...problems.notes.values()].some((n) => n.length > 0)
        ? { load: problems.load }
        : undefined;
    },
    hasCustomRun,
    languages: reader.languages,
    startedAt: flags.startedAt,
    initialPhase: contest.phase,
  };
}

async function hasCustomRunForm(
  api: Client,
  problems: readonly { id: ProblemId }[],
  signal?: AbortSignal,
): Promise<boolean> {
  // Both releases expose enable_user_input through the participant submit form.
  for (const p of problems) {
    const isEnabled = await api.read(
      { action: "view-problem-submit", params: { prob_id: p.id } },
      async (res) => {
        const body = await res.text();
        if (body.trimStart().startsWith("{")) {
          unwrap(body, "view-problem-submit");
        }
        checkStatus(res.status);
        checkLoginPage(body);
        return [...inertHtml(body).querySelectorAll("form")].some(
          (form) => form.querySelector("[name=file_input],[name=text_form_input]") !== null,
        );
      },
      signal,
    );
    if (isEnabled) {
      return true;
    }
  }
  return false;
}
