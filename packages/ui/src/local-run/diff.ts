import { type ChangedLine, type DiffSegment, highlightInlineBlock } from "./inline-diff.ts";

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
  let remaining = MAX_INLINE_COMPARISONS;

  const highlightBlock = (): void => {
    const comparisons = deleted.length * added.length;
    if (comparisons > 0 && comparisons <= remaining) {
      for (const { rowIndex, segments } of highlightInlineBlock(deleted, added)) {
        highlights.set(rowIndex, segments);
      }
      remaining -= comparisons;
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

type EdgeSlice = {
  readonly start: number;
  readonly endA: number;
  readonly endB: number;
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

const buildLcsTable = (
  prev: readonly string[],
  cur: readonly string[],
  slice: EdgeSlice,
): Int32Array => {
  const midN = slice.endA - slice.start;
  const midM = slice.endB - slice.start;
  const stride = midM + 1;
  const dp = new Int32Array((midN + 1) * stride);
  for (let i = midN - 1; i >= 0; i -= 1) {
    const prevVal = prev[slice.start + i];
    const rowOff = i * stride;
    const nextOff = (i + 1) * stride;
    for (let j = midM - 1; j >= 0; j -= 1) {
      const diag = dp[nextOff + j + 1] ?? 0;
      const down = dp[nextOff + j] ?? 0;
      const right = dp[rowOff + j + 1] ?? 0;
      dp[rowOff + j] = prevVal === cur[slice.start + j] ? diag + 1 : Math.max(down, right);
    }
  }
  return dp;
};

const shouldTakeDel = (
  dp: Int32Array,
  pos: { readonly x: number; readonly y: number; readonly midM: number },
): boolean =>
  pos.y >= pos.midM ||
  (dp[(pos.x + 1) * (pos.midM + 1) + pos.y] ?? 0) >= (dp[pos.x * (pos.midM + 1) + pos.y + 1] ?? 0);

type LcsStep = { readonly row: DiffRow; readonly dx: number; readonly dy: number };

const nextLcsStep = (
  dp: Int32Array,
  state: {
    readonly aText: string | undefined;
    readonly bText: string | undefined;
    readonly start: number;
    readonly x: number;
    readonly y: number;
    readonly midM: number;
  },
): LcsStep | null => {
  if (state.aText !== undefined && state.bText !== undefined && state.aText === state.bText) {
    return {
      row: plainRow({
        kind: "same",
        prevLine: state.start + state.x + 1,
        curLine: state.start + state.y + 1,
        text: state.aText,
      }),
      dx: 1,
      dy: 1,
    };
  }
  if (state.aText !== undefined && shouldTakeDel(dp, state)) {
    return {
      row: plainRow({
        kind: "del",
        prevLine: state.start + state.x + 1,
        curLine: null,
        text: state.aText,
      }),
      dx: 1,
      dy: 0,
    };
  }
  if (state.bText !== undefined) {
    return {
      row: plainRow({
        kind: "add",
        prevLine: null,
        curLine: state.start + state.y + 1,
        text: state.bText,
      }),
      dx: 0,
      dy: 1,
    };
  }
  return null;
};

const diffMiddleLcs = (
  prev: readonly string[],
  cur: readonly string[],
  slice: EdgeSlice,
): readonly DiffRow[] => {
  const midN = slice.endA - slice.start;
  const midM = slice.endB - slice.start;
  const dp = buildLcsTable(prev, cur, slice);
  const rows: DiffRow[] = [];
  let x = 0;
  let y = 0;
  while (x < midN || y < midM) {
    const step = nextLcsStep(dp, {
      aText: x < midN ? prev[slice.start + x] : undefined,
      bText: y < midM ? cur[slice.start + y] : undefined,
      start: slice.start,
      x,
      y,
      midM,
    });
    if (step === null) {
      break;
    }
    rows.push(step.row);
    x += step.dx;
    y += step.dy;
  }
  return rows;
};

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

/** Computes a line diff between two multi-line strings. */
export const diffText = (prev: string, cur: string): readonly DiffRow[] =>
  diffLines(prev.split("\n"), cur.split("\n"));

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
