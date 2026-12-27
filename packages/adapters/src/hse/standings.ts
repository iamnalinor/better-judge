import {
  type ProblemSummary,
  providerError,
  type StandingCell,
  type StandingRow,
  type Standings,
} from "@better-judge/contract";

import type { PublishedRow } from "./parse-group-page.ts";

import { type AssignmentIndex, assignmentIndex, assignmentLabels } from "./assignment-numbers.ts";

const PASSED = new Set(["AC", "OK", "RJ"]);

const publishedCells = (
  marks: PublishedRow["problems"],
  index: AssignmentIndex,
): readonly StandingCell[] =>
  marks.flatMap<StandingCell>(({ number, verdict }) => {
    const problem = index.get(number);
    if (problem === "ambiguous" && verdict !== undefined) {
      // A verdict in the wrong column is worse than no table.
      throw providerError({ kind: "protocol", retryable: false }, "HSE results mismatch", {
        reason: "ambiguous_problem",
        uiDiagnostic: `Several problems of this contest have the number ${number} from the group page`,
      });
    }
    return problem === undefined || problem === "ambiguous" || verdict === undefined
      ? []
      : { problemId: problem.id, verdict: { kind: verdict } };
  });

export function groupStandings(
  published: readonly PublishedRow[],
  problems: readonly ProblemSummary[],
): Standings {
  const labels = assignmentLabels(problems);
  const index = assignmentIndex(problems);
  const columns = problems.map((problem) => ({
    ...problem,
    shortName: labels.get(problem.id) ?? problem.shortName,
  }));
  const entries = published
    .map(({ displayName, isCurrentUser, problems: marks }) => {
      const cells = publishedCells(marks, index);
      // Counts the cells of the row, so that the sum always matches what the table shows.
      const solved = cells.filter(({ verdict }) => PASSED.has(verdict?.kind ?? "")).length;
      return { displayName, isCurrentUser, solved, cells };
    })
    .toSorted((a, b) =>
      a.solved === b.solved
        ? Number(b.isCurrentUser) - Number(a.isCurrentUser)
        : b.solved - a.solved,
    );

  const rows: StandingRow[] = [];
  const places = Map.groupBy(entries, (row) => row.solved);
  for (const tied of places.values()) {
    const start = rows.length + 1;
    const end = rows.length + tied.length;
    const place = start === end ? String(start) : `${start}–${end}`;
    rows.push(...tied.map((row) => ({ ...row, place })));
  }
  return { problems: columns, rows, frozen: false, virtual: false };
}
