import { describe, expect, it } from "vitest";

import type { Standings } from "@better-judge/contract";

import { standingsLayout } from "../src/screens/standings/standings-row.tsx";

const table = (penalty: number): Standings => ({
  problems: [],
  rows: [{ displayName: "Участник", isCurrentUser: false, solved: 1, penalty, cells: [] }],
  frozen: false,
  virtual: false,
});

describe("standings layout", () => {
  it("keeps the usual width for a short penalty", () => {
    expect(standingsLayout(table(120)).penaltyWidth).toBe(72);
  });

  it("widens the column and the table for a long penalty", () => {
    const usual = standingsLayout(table(120));
    const long = standingsLayout(table(14_193_754));
    expect(long.penaltyWidth).toBe(104);
    expect(long.minWidth - usual.minWidth).toBe(32);
  });
});
