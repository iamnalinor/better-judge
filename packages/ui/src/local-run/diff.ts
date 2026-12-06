export type DiffSegment = {
  readonly text: string;
  readonly highlight: boolean;
};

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
const MAX_INLINE_LENGTH = 2000;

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
  segments: [{ text, highlight: false }],
});

const splitInline = (
  text: string,
  prefixLen: number,
  suffixLen: number,
): readonly DiffSegment[] => [
  { text: text.slice(0, prefixLen), highlight: false },
  { text: text.slice(prefixLen, text.length - suffixLen), highlight: true },
  { text: text.slice(text.length - suffixLen), highlight: false },
];

const computeInlinePair = (
  deletedText: string,
  insertedText: string,
): null | { readonly del: readonly DiffSegment[]; readonly add: readonly DiffSegment[] } => {
  if (deletedText.length > MAX_INLINE_LENGTH || insertedText.length > MAX_INLINE_LENGTH) {
    return null;
  }
  let prefix = 0;
  while (
    prefix < deletedText.length &&
    prefix < insertedText.length &&
    deletedText[prefix] === insertedText[prefix]
  ) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < deletedText.length - prefix &&
    suffix < insertedText.length - prefix &&
    deletedText[deletedText.length - 1 - suffix] === insertedText[insertedText.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  return {
    del: splitInline(deletedText, prefix, suffix),
    add: splitInline(insertedText, prefix, suffix),
  };
};

const highlightAdjacentPair = (
  prevRow: DiffRow | undefined,
  curRow: DiffRow | undefined,
): null | { readonly del: DiffRow; readonly add: DiffRow } => {
  if (prevRow?.kind !== "del" || curRow?.kind !== "add") {
    return null;
  }
  const deletedText = prevRow.segments[0]?.text;
  const insertedText = curRow.segments[0]?.text;
  if (deletedText === undefined || insertedText === undefined) {
    return null;
  }
  const pair = computeInlinePair(deletedText, insertedText);
  if (pair === null) {
    return null;
  }
  return {
    del: { ...prevRow, segments: pair.del },
    add: { ...curRow, segments: pair.add },
  };
};

const highlightInlinePairs = (rows: readonly DiffRow[]): readonly DiffRow[] => {
  const result = [...rows];
  for (let i = 1; i < result.length; i += 1) {
    const highlighted = highlightAdjacentPair(result[i - 1], result[i]);
    if (highlighted === null) {
      continue;
    }
    result[i - 1] = highlighted.del;
    result[i] = highlighted.add;
  }
  return result;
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
    midN * midM <= MAX_DP_CELLS
      ? diffMiddleLcs(prev, cur, slice)
      : diffMiddleLinear(prev, cur, slice);
  const suffixRows = collectSameRange(prev, {
    prevOffset: slice.endA,
    curOffset: slice.endB,
    count: prev.length - slice.endA,
  });

  return highlightInlinePairs([...prefixRows, ...middleRows, ...suffixRows]);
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
