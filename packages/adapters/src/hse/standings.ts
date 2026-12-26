import type { ProblemSummary, StandingCell, StandingRow, Standings } from "@better-judge/contract";

import type { PublishedRow } from "./parse-group-page.ts";

import { assignmentNumber } from "./display.ts";

export function groupStandings(
  published: readonly PublishedRow[],
  problems: readonly ProblemSummary[],
): Standings {
  const columns = problems.map((problem) => ({
    ...problem,
    shortName: assignmentNumber(problem.shortName),
  }));
  const byNumber = new Map(columns.map((problem) => [problem.shortName, problem.id]));
  const entries = published
    .map(({ displayName, isCurrentUser, problems: marks }) => ({
      displayName,
      isCurrentUser,
      solved: marks.filter(
        ({ verdict }) => verdict === "OK" || verdict === "AC" || verdict === "RJ",
      ).length,
      cells: marks.flatMap<StandingCell>(({ number, verdict }) => {
        const problemId = byNumber.get(number);
        return problemId === undefined || verdict === undefined
          ? []
          : { problemId, verdict: { kind: verdict } };
      }),
    }))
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
