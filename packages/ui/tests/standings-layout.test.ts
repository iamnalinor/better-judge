import { describe, expect, it } from "vitest";

import type { Standings } from "@better-judge/contract";

import { standingsLayout } from "../src/screens/standings/standings-layout.ts";

const table = (...penalties: (number | undefined)[]): Standings => ({
  problems: [],
  rows: penalties.map((penalty) => ({
    displayName: "Участник",
    isCurrentUser: false,
    solved: 1,
    ...(penalty !== undefined && { penalty }),
    cells: [],
  })),
  frozen: false,
  virtual: false,
});

describe("standings layout", () => {
  it("keeps the usual width for a short penalty", () => {
    expect(standingsLayout(table(120)).penaltyWidth).toBe(72);
  });

  it("uses the longest value regardless of row order and omits the column without penalties", () => {
    const rows = [120, undefined, 14_193_754];
    const layout = standingsLayout(table(...rows));
    expect(layout.penaltyWidth).toBe(104);
    const reversed = table(...rows.toReversed());
    expect(standingsLayout(reversed)).toEqual(layout);
    const empty = standingsLayout(table(undefined, undefined));
    expect(empty.hasPenalty).toBe(false);
    expect(layout.minWidth - empty.minWidth).toBe(104);
  });

  it("widens the column and the table for a long penalty", () => {
    const usual = standingsLayout(table(120));
    const long = standingsLayout(table(14_193_754));
    expect(long.penaltyWidth).toBe(104);
    expect(long.minWidth - usual.minWidth).toBe(32);
  });
});
