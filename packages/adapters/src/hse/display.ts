import {
  type ContestSession,
  type ContestStatus,
  extendSession,
  type ProblemSummary,
} from "@better-judge/contract";

import { withoutInlineExamples } from "./examples.ts";

export const assignmentNumber = (name: string): string => name.replace(/^\d+-([1-9]\d*)$/u, "$1");

// HSE chips show the latest submission, just like the catalog. eJudge's
// credited run can still refer to a previous WA after an AC.
function label<T extends ProblemSummary>(problem: T) {
  const { bestRun: _run, bestScore: _score, solved: _solved, ...task } = problem;
  return { ...task, shortName: assignmentNumber(problem.shortName) };
}

// The catalog reads a contest opened for an account through either of two reads besides the status.
function assignment(status: ContestStatus): ContestStatus {
  return {
    ...status,
    showScores: false,
    problems: status.problems.map((problem) => label(problem)),
  };
}

export function displaySession(
  session: ContestSession,
  homework?: Pick<ContestSession, "deadlines" | "standings" | "variant">,
): ContestSession {
  const extended = extendSession(session, {
    status: async (request) => assignment(await session.status(request)),
    problem: async (id, signal) => label(await session.problem(id, signal)),
    runs: async (filter, signal) => {
      const runs = await session.runs(filter, signal);
      return runs.map((run) => ({ ...run, showScores: false }));
    },
    run: async (id, signal) => ({
      ...(await session.run(id, signal)),
      showScores: false,
    }),
    statement: async (id, signal) => withoutInlineExamples(await session.statement(id, signal)),
    ...(homework?.deadlines !== undefined && { deadlines: homework.deadlines }),
    ...(homework?.standings !== undefined && { standings: homework.standings }),
    ...(homework?.variant !== undefined && { variant: homework.variant }),
  });
  if (homework === undefined) {
    Object.defineProperty(extended, "standings", {
      value: undefined,
      configurable: true,
      enumerable: true,
    });
  }
  return extended;
}
