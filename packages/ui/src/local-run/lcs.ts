export type EdgeSlice = {
  readonly start: number;
  readonly endA: number;
  readonly endB: number;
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

type LcsEdit = {
  readonly kind: "add" | "del" | "same";
  readonly prevIndex: null | number;
  readonly curIndex: null | number;
  readonly text: string;
};

const nextEdit = (
  dp: Int32Array,
  state: {
    readonly aText: string | undefined;
    readonly bText: string | undefined;
    readonly start: number;
    readonly x: number;
    readonly y: number;
    readonly midM: number;
  },
): LcsEdit | undefined => {
  const { aText, bText, start, x, y } = state;
  const prevIndex = start + x;
  const curIndex = start + y;
  if (aText !== undefined && aText === bText) {
    return { kind: "same", prevIndex, curIndex, text: aText };
  }
  if (aText !== undefined && shouldTakeDel(dp, state)) {
    return { kind: "del", prevIndex, curIndex: null, text: aText };
  }
  return bText === undefined ? undefined : { kind: "add", prevIndex: null, curIndex, text: bText };
};

/** Walks the diff for a slice whose table size has already been checked by the caller. */
export function* lcsEdits(
  prev: readonly string[],
  cur: readonly string[],
  slice: EdgeSlice,
): Generator<LcsEdit, void> {
  const midN = slice.endA - slice.start;
  const midM = slice.endB - slice.start;
  const dp = buildLcsTable(prev, cur, slice);
  let x = 0;
  let y = 0;
  while (x < midN || y < midM) {
    const edit = nextEdit(dp, {
      aText: x < midN ? prev[slice.start + x] : undefined,
      bText: y < midM ? cur[slice.start + y] : undefined,
      start: slice.start,
      x,
      y,
      midM,
    });
    if (edit === undefined) {
      break;
    }
    yield edit;
    x += Number(edit.prevIndex !== null);
    y += Number(edit.curIndex !== null);
  }
}
