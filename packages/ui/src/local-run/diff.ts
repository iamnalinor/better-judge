import { type ChangedLine, type DiffSegment, highlightInlineBlock } from "./inline-diff.ts";
import { type EdgeSlice, lcsEdits } from "./lcs.ts";

export type { DiffSegment } from "./inline-diff.ts";

export type DiffRowKind = "add" | "del" | "same";

export type DiffRow = {
  readonly kind: DiffRowKind;
  readonly prevLine: null | number;
  readonly curLine: null | number;
  readonly segments: readonly DiffSegment[];
};

export type DiffStat = {
  readonly added: number;
  readonly removed: number;
};

/** Maximum DP cell budget (~400k cells) before falling back to a fast linear diff. */
const MAX_DP_CELLS = 400_000;

/** Total pair comparisons allowed for character-level highlighting in one diff. */
const MAX_INLINE_COMPARISONS = 4096;

/** Total DP cell budget for character diffs across matched pairs. */
const MAX_INLINE_DP_CELLS = 262_144;

type PlainRowInput = {
  readonly kind: DiffRowKind;
  readonly prevLine: null | number;
  readonly curLine: null | number;
  readonly text: string;
};

const plainRow = ({ curLine, kind, prevLine, text }: PlainRowInput): DiffRow => ({
  kind,
  prevLine,
  curLine,
  segments: [{ text, highlight: kind !== "same" }],
});

const highlightInlinePairs = (rows: readonly DiffRow[]): readonly DiffRow[] => {
  const highlights = new Map<number, readonly DiffSegment[]>();
  const deleted: ChangedLine[] = [];
  const added: ChangedLine[] = [];
  let remainingComparisons = MAX_INLINE_COMPARISONS;
  let remainingCells = MAX_INLINE_DP_CELLS;

  const canSpendCells = (cells: number): boolean => {
    if (cells > remainingCells) {
      return false;
    }
    remainingCells -= cells;
    return true;
  };

  const highlightBlock = (): void => {
    const comparisons = deleted.length * added.length;
    if (comparisons > 0 && comparisons <= remainingComparisons) {
      for (const { rowIndex, segments } of highlightInlineBlock(deleted, added, canSpendCells)) {
        highlights.set(rowIndex, segments);
      }
      remainingComparisons -= comparisons;
    }
    deleted.length = 0;
    added.length = 0;
  };

  for (const [rowIndex, row] of rows.entries()) {
    if (row.kind === "same") {
      highlightBlock();
    } else {
      const block = row.kind === "del" ? deleted : added;
      block.push({ rowIndex, text: row.segments[0]?.text ?? "" });
    }
  }
  highlightBlock();

  return rows.map((row, rowIndex) => {
    const segments = highlights.get(rowIndex);
    return segments === undefined ? row : { ...row, segments };
  });
};

const trimCommonEdges = (prev: readonly string[], cur: readonly string[]): EdgeSlice => {
  let start = 0;
  while (start < prev.length && start < cur.length && prev[start] === cur[start]) {
    start += 1;
  }
  let endA = prev.length;
  let endB = cur.length;
  while (endA > start && endB > start && prev[endA - 1] === cur[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  return { start, endA, endB };
};

const diffMiddleLcs = (
  prev: readonly string[],
  cur: readonly string[],
  slice: EdgeSlice,
): readonly DiffRow[] =>
  Array.from(lcsEdits(prev, cur, slice), ({ kind, prevIndex, curIndex, text }) =>
    plainRow({
      kind,
      prevLine: prevIndex === null ? null : prevIndex + 1,
      curLine: curIndex === null ? null : curIndex + 1,
      text,
    }),
  );

const diffMiddleLinear = (
  prev: readonly string[],
  cur: readonly string[],
  slice: EdgeSlice,
): readonly DiffRow[] => {
  const rows: DiffRow[] = [];
  for (let i = slice.start; i < slice.endA; i += 1) {
    const line = prev[i];
    if (line !== undefined) {
      rows.push(plainRow({ kind: "del", prevLine: i + 1, curLine: null, text: line }));
    }
  }
  for (let j = slice.start; j < slice.endB; j += 1) {
    const line = cur[j];
    if (line !== undefined) {
      rows.push(plainRow({ kind: "add", prevLine: null, curLine: j + 1, text: line }));
    }
  }
  return rows;
};

const collectSameRange = (
  lines: readonly string[],
  range: { readonly prevOffset: number; readonly curOffset: number; readonly count: number },
): readonly DiffRow[] => {
  const rows: DiffRow[] = [];
  for (let i = 0; i < range.count; i += 1) {
    const line = lines[range.prevOffset + i];
    if (line !== undefined) {
      rows.push(
        plainRow({
          kind: "same",
          prevLine: range.prevOffset + i + 1,
          curLine: range.curOffset + i + 1,
          text: line,
        }),
      );
    }
  }
  return rows;
};

/** Computes a line diff using LCS with prefix/suffix trimming and linear fallback for huge files. */
export const diffLines = (prev: readonly string[], cur: readonly string[]): readonly DiffRow[] => {
  const slice = trimCommonEdges(prev, cur);
  const prefixRows = collectSameRange(prev, { prevOffset: 0, curOffset: 0, count: slice.start });

  const midN = slice.endA - slice.start;
  const midM = slice.endB - slice.start;
  if (midN === 0 && midM === 0) {
    return prefixRows;
  }

  const middleRows =
    midN > 0 && midM > 0 && (midN + 1) * (midM + 1) <= MAX_DP_CELLS
      ? highlightInlinePairs(diffMiddleLcs(prev, cur, slice))
      : diffMiddleLinear(prev, cur, slice);
  const suffixRows = collectSameRange(prev, {
    prevOffset: slice.endA,
    curOffset: slice.endB,
    count: prev.length - slice.endA,
  });

  return [...prefixRows, ...middleRows, ...suffixRows];
};

/** A final newline terminates the current line without adding another line to the output. */
export const withoutFinalNewline = (text: string): string =>
  text.replaceAll("\r\n", "\n").replace(/\n$/u, "");

/** Computes a line diff between two multi-line strings. */
export const diffText = (prev: string, cur: string): readonly DiffRow[] =>
  diffLines(withoutFinalNewline(prev).split("\n"), withoutFinalNewline(cur).split("\n"));

/** Counts added and removed lines in a computed diff. */
export const diffStat = (rows: readonly DiffRow[]): DiffStat => {
  let added = 0;
  let removed = 0;
  for (const row of rows) {
    if (row.kind === "add") {
      added += 1;
    } else if (row.kind === "del") {
      removed += 1;
    }
  }
  return { added, removed };
};
