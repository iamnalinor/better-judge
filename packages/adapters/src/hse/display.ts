import {
  type ContestSession,
  type ContestStatus,
  extendSession,
  type ProblemId,
  type ProblemSummary,
} from "@better-judge/contract";

import { assignmentLabels } from "./assignment-numbers.ts";
import { withoutInlineExamples } from "./examples.ts";

// HSE chips show the latest submission, just like the catalog. eJudge's
// credited run can still refer to a previous WA after an AC.
function label<T extends ProblemSummary>(problem: T, shortName: string) {
  const { bestRun: _run, bestScore: _score, solved: _solved, ...task } = problem;
  return { ...task, shortName };
}

// The catalog reads a contest opened for an account through either of two reads besides the status.
function assignment(status: ContestStatus): ContestStatus {
  const labels = assignmentLabels(status.problems);
  return {
    ...status,
    showScores: false,
    problems: status.problems.map((problem) =>
      label(problem, labels.get(problem.id) ?? problem.shortName),
    ),
  };
}

export function displaySession(
  session: ContestSession,
  homework?: Pick<ContestSession, "deadlines" | "publication" | "standings" | "variant">,
): ContestSession {
  // One problem does not show whether another shares its number. Until a status does, the judge's name stays.
  let shown: ReadonlyMap<ProblemId, string> = new Map();
  const extended = extendSession(session, {
    status: async (request) => {
      const status = assignment(await session.status(request));
      shown = new Map(status.problems.map(({ id, shortName }) => [id, shortName]));
      return status;
    },
    problem: async (id, signal) => {
      const problem = await session.problem(id, signal);
      return label(problem, shown.get(id) ?? problem.shortName);
    },
    runs: async (filter, signal) => {
      const runs = await session.runs(filter, signal);
      return runs.map((run) => ({ ...run, showScores: false }));
    },
    run: async (id, signal) => ({
      ...(await session.run(id, signal)),
      showScores: false,
    }),
    statement: async (id, signal) => withoutInlineExamples(await session.statement(id, signal)),
    ...(homework?.publication !== undefined && { publication: homework.publication }),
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
