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

  it.each([{ insertions: [] }, { insertions: ["header"] }])(
    "pairs separate replacements within a block with $insertions inserted first",
    ({ insertions }) => {
      const rows = diffLines(["alpha=1", "beta=2"], [...insertions, "alpha=3", "beta=4"]);
      expect(
        rows.map(({ segments }) =>
          segments.filter(({ highlight }) => highlight).map(({ text }) => text),
        ),
      ).toEqual([["1"], ["2"], ...insertions.map((text) => [text]), ["3"], ["4"]]);
    },
  );

  it("keeps unchanged text between edits of a confidently matched line", () => {
    const rows = diffText("value=1 + 2 units", "value=3 + 4 units");
    expect(rows.map(({ segments }) => segments)).toEqual(
      [
        ["1", "2"],
        ["3", "4"],
      ].map(([first, second]) => [
        { text: "value=", highlight: false },
        { text: first, highlight: true },
        { text: " + ", highlight: false },
        { text: second, highlight: true },
        { text: " units", highlight: false },
      ]),
    );
  });

  it("keeps a single highlighted span when the interior exceeds the character diff budget", () => {
    const start = "a".repeat(600);
    const before = `${"x".repeat(260)} + ${"y".repeat(260)}`;
    const after = `${"X".repeat(260)} + ${"Y".repeat(260)}`;
    const rows = diffText(`${start}${before} units`, `${start}${after} units`);

    expect(rows.map(({ segments }) => segments)).toEqual(
      [before, after].map((text) => [
        { text: start, highlight: false },
        { text, highlight: true },
        { text: " units", highlight: false },
      ]),
    );
  });

  it("shares the character diff budget across changed blocks", () => {
    const prefix = "key=".repeat(75);
    const deleted = `${"x".repeat(120)} + ${"y".repeat(120)}`;
    const added = `${"X".repeat(120)} + ${"Y".repeat(120)}`;
    const anchors = ["one", "two", "three", "four", "five"];
    const rows = diffLines(
      anchors.flatMap((anchor) => [prefix + deleted, anchor]),
      anchors.flatMap((anchor) => [prefix + added, anchor]),
    );

    const removed = rows.filter(({ kind }) => kind === "del");
    expect(removed.map(({ segments }) => segments.map(({ text }) => text))).toEqual([
      ...anchors.slice(0, 4).map(() => [prefix, "x".repeat(120), " + ", "y".repeat(120), ""]),
      [prefix, deleted, ""],
    ]);
  });

  it.each([
    { before: ["value=1", "value=2"], after: ["value=3"] },
    { before: ["value=1"], after: ["value=2", "value=3"] },
    { before: ["sample value=1"], after: ["sample value=2", "sample value=33"] },
    { before: ["        cats"], after: ["        dogs"] },
  ])(
    "highlights whole lines for ambiguous or unrelated candidates ($before → $after)",
    ({ before, after }) => {
      const rows = diffLines(before, after);
      expect(rows.map(({ segments }) => segments)).toEqual(
        [...before, ...after].map((text) => [{ text, highlight: true }]),
      );
    },
  );

  it("does not match across unchanged lines", () => {
    const rows = diffLines(["alpha=1", "anchor", "beta=2"], ["beta=3", "anchor", "alpha=4"]);
    expect(rows.map(({ segments }) => segments)).toEqual(
      ["alpha=1", "beta=3", "anchor", "beta=2", "alpha=4"].map((text) => [
        { text, highlight: text !== "anchor" },
      ]),
    );
  });

  it("bounds similarity work across all changed blocks", () => {
    const keys = Array.from({ length: 64 }, (_, i) => String(i).padStart(2, "0").repeat(8));
    const before = keys.map((key) => `${key}=1`);
    const after = keys.map((key) => `${key}=2`);
    const rows = diffLines([...before, "anchor", ...before], [...after, "anchor", ...after]);
    const inline = rows.filter(({ segments }) => segments.length > 1);
    expect(inline).toHaveLength(128);
    expect(inline.every(({ prevLine, curLine }) => (prevLine ?? curLine ?? 0) <= 64)).toBe(true);
    expect(rows.at(-1)?.segments).toEqual([{ text: after.at(-1), highlight: true }]);
  });

  it("leaves oversized blocks and long lines fully highlighted", () => {
    const before = Array.from({ length: 65 }, (_, i) => `answer ${i} = 1`);
    const after = Array.from({ length: 65 }, (_, i) => `answer ${i} = 2`);
    const longLine = "x".repeat(2000);
    const rows = diffLines(
      [...before, "anchor", `${longLine}1`],
      [...after, "anchor", `${longLine}2`],
    );
    expect(rows.map(({ segments }) => segments)).toEqual(
      [...before, ...after, "anchor", `${longLine}1`, `${longLine}2`].map((text) => [
        { text, highlight: text !== "anchor" },
      ]),
    );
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

  it("ignores a final line terminator but preserves a genuinely added blank line", () => {
    expect(diffStat(diffText("5", "5\n"))).toEqual({ added: 0, removed: 0 });
    expect(diffStat(diffText("5\r\n", "5\n\n"))).toEqual({ added: 1, removed: 0 });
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
    expect(
      rows.every(({ segments }) => segments.length === 1 && segments[0]?.highlight === true),
    ).toBe(true);
  });
});
