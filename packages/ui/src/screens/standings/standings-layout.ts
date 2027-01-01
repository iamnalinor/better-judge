import type { Standings } from "@better-judge/contract";

export type StandingsLayout = {
  readonly cellWidth: number;
  readonly hasPenalty: boolean;
  readonly isByPoints: boolean;
  readonly maxWidth: number;
  readonly minWidth: number;
  readonly penaltyWidth: number;
  readonly placeWidth: number;
};

export const standingsLayout = ({ problems, rows }: Standings): StandingsLayout => {
  const isByPoints = rows.some((row) => row.score !== undefined);
  const hasPenalty = rows.some((row) => row.penalty !== undefined);
  const cellWidth = isByPoints ? 36 : 32;
  let placeLength = 2;
  let penaltyLength = 0;
  for (const row of rows) {
    placeLength = Math.max(placeLength, row.place?.length ?? 0);
    penaltyLength = Math.max(penaltyLength, String(row.penalty ?? "").length);
  }
  const placeWidth = placeLength * 10 + 28;
  // Months of penalty minutes in a long contest do not fit the usual width.
  const penaltyWidth = Math.max(72, penaltyLength * 10 + 24);
  // Same columns and desktop gutters as the prototype.
  const tableWidth = placeWidth + 176 + 24 + problems.length * (cellWidth + 3) + 68;
  const minWidth = tableWidth + (hasPenalty ? penaltyWidth : 0);
  const maxWidth = Math.max(1088, minWidth + 48);
  return { cellWidth, hasPenalty, isByPoints, maxWidth, minWidth, penaltyWidth, placeWidth };
};
