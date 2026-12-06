import type {
  RunSummary,
  StandingCell,
  StandingRow,
  Standings,
  Verdict,
} from "@better-judge/contract";

import type { Tweaks } from "./tweaks.ts";

import { participantNames } from "./fixture-sources.ts";
import { seededNumber } from "./seeded-number.ts";
import { type MockContest, summarizeProblem } from "./world.ts";

type KnownKind = Exclude<Verdict["kind"], "unknown">;
type Random = (limit: number) => number;
type CellResult = Omit<StandingCell, "problemId">;

const FAILURES: readonly KnownKind[] = ["WA", "WA", "TL", "RT", "CE", "PE", "ML"];
const PARTIALS = [20, 35, 40, 50, 58, 65, 75, 85];

export const isAccepted = (verdict?: Verdict): boolean =>
  verdict?.kind === "OK" || verdict?.kind === "AC";

const totals = (
  cells: readonly StandingCell[],
  hasPoints: boolean,
): Required<Pick<StandingRow, "score" | "solved">> => {
  let solved = 0;
  let score = 0;
  for (const cell of cells) {
    solved += Number(isAccepted(cell.verdict));
    score += hasPoints ? (cell.score ?? 0) : 0;
  }
  return { solved, score };
};

const result = (kind: KnownKind, scoring: Tweaks["scoring"], score: number): CellResult => ({
  verdict: { kind },
  ...(scoring === "points" && { score }),
});

const failureCell = (random: Random, scoring: Tweaks["scoring"]): CellResult =>
  result(FAILURES[random(FAILURES.length)] ?? "WA", scoring, 0);

const partialCell = (random: Random): CellResult =>
  result("PT", "points", PARTIALS[random(PARTIALS.length)] ?? 0);

const attemptedCell = (random: Random, scoring: Tweaks["scoring"]): CellResult => {
  const hasPoints = scoring === "points";
  const roll = random(hasPoints ? 14 : 12);
  if (roll < 7) {
    return result("OK", scoring, 100);
  }
  if (roll < 9) {
    return result("AC", scoring, 0);
  }
  if (hasPoints && roll < 11) {
    return partialCell(random);
  }
  const rejected = hasPoints ? 11 : 9;
  return roll === rejected ? result("RJ", scoring, 0) : failureCell(random, scoring);
};

const remainingCell = (random: Random, scoring: Tweaks["scoring"]): CellResult => {
  if (scoring === "count") {
    return random(3) === 0 ? failureCell(random, scoring) : {};
  }
  const roll = random(5);
  if (roll === 0) {
    return partialCell(random);
  }
  return roll === 1 ? failureCell(random, scoring) : {};
};

const pickVariant = (random: Random, size: number, count: number): ReadonlySet<number> => {
  const indexes = Array.from({ length: count }, (_, index) => index);
  if (size >= count) {
    return new Set(indexes);
  }
  for (let index = count - 1; index > 0; index -= 1) {
    const swap = random(index + 1);
    const value = indexes[index] ?? index;
    indexes[index] = indexes[swap] ?? swap;
    indexes[swap] = value;
  }
  return new Set(indexes.slice(0, size));
};

const rowsFor = (
  problems: Standings["problems"],
  contest: MockContest,
  { scoring, penalty }: Tweaks,
): readonly StandingRow[] => {
  const random = seededNumber(Number(contest.id) * 7 + 3);
  const size = contest.problems.length;
  return participantNames.map((displayName) => {
    const active = pickVariant(random, size, problems.length);
    const skill = Math.min(random(size + 2), random(size + 2)) - 1;
    let slot = 0;
    const cells = problems.map(({ id }, index) => {
      if (!active.has(index)) {
        return { problemId: id };
      }
      const cell =
        slot++ <= skill ? attemptedCell(random, scoring) : remainingCell(random, scoring);
      return { problemId: id, ...cell };
    });
    let minutes = 0;
    for (const cell of cells) {
      if (isAccepted(cell.verdict)) {
        minutes += 15 + random(150);
      }
    }
    const { solved, score } = totals(cells, scoring === "points");
    return {
      displayName,
      cells,
      solved,
      isCurrentUser: false,
      ...(scoring === "points" && { score }),
      ...(penalty && { penalty: minutes }),
    };
  });
};

const compareRanks = (a: StandingRow, b: StandingRow): number => {
  const scoreDifference = (b.score ?? b.solved ?? 0) - (a.score ?? a.solved ?? 0);
  return scoreDifference === 0 ? (a.penalty ?? 0) - (b.penalty ?? 0) : scoreDifference;
};

const rankedRows = (rows: readonly StandingRow[]): readonly StandingRow[] => {
  const ordered = rows.toSorted((a, b) => {
    const difference = compareRanks(a, b);
    return difference === 0 ? Number(b.isCurrentUser) - Number(a.isCurrentUser) : difference;
  });
  const ranked: StandingRow[] = [];
  let start = 0;
  while (start < ordered.length) {
    const leader = ordered[start];
    if (leader === undefined) {
      break;
    }
    const tied = ordered.slice(start).findIndex((row) => compareRanks(row, leader) !== 0);
    const end = tied === -1 ? ordered.length : start + tied;
    const place = start + 1 === end ? String(end) : `${start + 1}–${end}`;
    ranked.push(...ordered.slice(start, end).map((row) => ({ ...row, place })));
    start = end;
  }
  return ranked;
};

const currentRow = (
  problems: Standings["problems"],
  { displayName, runs }: { readonly displayName: string; readonly runs: readonly RunSummary[] },
  tweaks: Tweaks,
): StandingRow => {
  const hasPoints = tweaks.scoring === "points";
  const cells = problems.map(({ id }) => {
    const last = runs.findLast(
      ({ problemId, verdict }) =>
        problemId === id && verdict.kind !== "Q" && verdict.kind !== "RUN",
    );
    return {
      problemId: id,
      ...(last !== undefined && {
        verdict: last.verdict,
        ...(hasPoints && { score: last.score ?? 0 }),
      }),
    };
  });
  const { solved, score } = totals(cells, hasPoints);
  return {
    displayName,
    cells,
    solved,
    isCurrentUser: true,
    ...(hasPoints && { score }),
    ...(tweaks.penalty && { penalty: solved === 0 ? 0 : 40 + solved * 29 }),
  };
};

export const standingsFor = (
  contest: MockContest,
  current: { readonly displayName: string; readonly runs: readonly RunSummary[] },
  tweaks: Tweaks,
): Standings => {
  const numbers = contest.allProblemNos ?? contest.problems.map(({ no }) => no);
  const named = new Map(contest.problems.map(({ no, title }) => [no, title]));
  const problems = numbers.map((no) => summarizeProblem(no, named.get(no), tweaks.numbering));
  const rows = [...rowsFor(problems, contest, tweaks), currentRow(problems, current, tweaks)];
  return { problems, rows: rankedRows(rows), frozen: false, virtual: false };
};
