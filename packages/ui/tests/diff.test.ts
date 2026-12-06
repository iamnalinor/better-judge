import { describe, expect, it } from "vitest";

import { diffLines, diffStat, diffText } from "@better-judge/ui/local-run";

describe("diffLines, diffText, and diffStat", () => {
  it("returns all-same rows and zero stat for identical input", () => {
    const rows = diffLines(["alpha", "beta"], ["alpha", "beta"]);
    expect(rows).toEqual([
      { kind: "same", prevLine: 1, curLine: 1, segments: [{ text: "alpha", highlight: false }] },
      { kind: "same", prevLine: 2, curLine: 2, segments: [{ text: "beta", highlight: false }] },
    ]);
    expect(diffStat(rows)).toEqual({ added: 0, removed: 0 });
  });

  it("highlights inline changes on adjacent del/add pairs", () => {
    const rows = diffText("answer = 42\ndone", "answer = 43\ndone");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({
      kind: "del",
      prevLine: 1,
      curLine: null,
      segments: [
        { text: "answer = 4", highlight: false },
        { text: "2", highlight: true },
        { text: "", highlight: false },
      ],
    });
    expect(rows[1]).toEqual({
      kind: "add",
      prevLine: null,
      curLine: 1,
      segments: [
        { text: "answer = 4", highlight: false },
        { text: "3", highlight: true },
        { text: "", highlight: false },
      ],
    });
    expect(rows[2]?.kind).toBe("same");
    expect(diffStat(rows)).toEqual({ added: 1, removed: 1 });
  });

  it.each([
    ["😀", "😁"],
    ["😀", "🨀"],
  ])("highlights whole code points for %s and %s", (a, b) => {
    const rows = diffText(`x${a}y`, `x${b}y`);
    expect(rows.map((row) => row.segments)).toEqual(
      [a, b].map((text) => [
        { text: "x", highlight: false },
        { text, highlight: true },
        { text: "y", highlight: false },
      ]),
    );
  });

  it("computes minimal LCS insertions and deletions around common prefix and suffix", () => {
    const rows = diffLines(["a", "b", "c", "d"], ["a", "x", "c", "y", "d"]);
    expect(rows.map((row) => [row.kind, row.prevLine, row.curLine])).toEqual([
      ["same", 1, 1],
      ["del", 2, null],
      ["add", null, 2],
      ["same", 3, 3],
      ["add", null, 4],
      ["same", 4, 5],
    ]);
    expect(diffStat(rows)).toEqual({ added: 2, removed: 1 });
  });

  it("handles empty strings cleanly", () => {
    const rows = diffText("", "hello");
    expect(diffStat(rows)).toEqual({ added: 1, removed: 1 });
    expect(rows[0]?.kind).toBe("del");
    expect(rows[1]?.kind).toBe("add");
  });

  it("falls back to linear diff when DP budget is exceeded", () => {
    // The payload fits (632²), but the table with its sentinel row and column (633²) does not.
    const prev = Array.from({ length: 632 }, (_, i) => `old-${i}`);
    const cur = Array.from({ length: 632 }, (_, i) => `new-${i}`);
    prev[1] = "shared";
    cur[1] = "shared";
    const rows = diffLines(prev, cur);
    expect(rows).toHaveLength(1264);
    expect(diffStat(rows)).toEqual({ added: 632, removed: 632 });
  });
});
