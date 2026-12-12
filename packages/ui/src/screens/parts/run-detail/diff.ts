export type DiffOp = {
  readonly kind: "add" | "del" | "same";
  readonly line: string;
  readonly oldNo?: number;
  readonly newNo?: number;
};

export type DiffStats = {
  readonly add: number;
  readonly del: number;
};

const MAX_LCS_CELLS = 250_000;

const buildFallbackDiff = (
  oldLines: readonly string[],
  newLines: readonly string[],
): readonly DiffOp[] => [
  ...oldLines.map((line, idx): DiffOp => ({ kind: "del", line, oldNo: idx + 1 })),
  ...newLines.map((line, idx): DiffOp => ({ kind: "add", line, newNo: idx + 1 })),
];

const buildLcsTable = (oldLines: readonly string[], newLines: readonly string[]): Int32Array => {
  const m = oldLines.length;
  const n = newLines.length;
  const width = n + 1;
  const table = new Int32Array((m + 1) * width);
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      const idx = i * width + j;
      table[idx] =
        oldLines[i] === newLines[j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }
  return table;
};

const stepTrace = (
  {
    oldLines,
    newLines,
    table,
  }: {
    readonly oldLines: readonly string[];
    readonly newLines: readonly string[];
    readonly table: Int32Array;
  },
  pos: { readonly i: number; readonly j: number },
): { readonly op: DiffOp; readonly i: number; readonly j: number } => {
  const width = newLines.length + 1;
  const oldLine = oldLines[pos.i] ?? "";
  const newLine = newLines[pos.j] ?? "";
  if (oldLine === newLine) {
    return {
      op: { kind: "same", line: newLine, oldNo: pos.i + 1, newNo: pos.j + 1 },
      i: pos.i + 1,
      j: pos.j + 1,
    };
  }
  const shouldDelete =
    (table[(pos.i + 1) * width + pos.j] ?? 0) >= (table[pos.i * width + pos.j + 1] ?? 0);
  return shouldDelete
    ? { op: { kind: "del", line: oldLine, oldNo: pos.i + 1 }, i: pos.i + 1, j: pos.j }
    : { op: { kind: "add", line: newLine, newNo: pos.j + 1 }, i: pos.i, j: pos.j + 1 };
};

const traceLcsOps = (
  oldLines: readonly string[],
  newLines: readonly string[],
  table: Int32Array,
): readonly DiffOp[] => {
  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < oldLines.length && j < newLines.length) {
    const next = stepTrace({ oldLines, newLines, table }, { i, j });
    ops.push(next.op);
    i = next.i;
    j = next.j;
  }
  return [
    ...ops,
    ...oldLines
      .slice(i)
      .map((line, offset): DiffOp => ({ kind: "del", line, oldNo: i + offset + 1 })),
    ...newLines
      .slice(j)
      .map((line, offset): DiffOp => ({ kind: "add", line, newNo: j + offset + 1 })),
  ];
};

const canDiffExactly = (oldLines: readonly string[], newLines: readonly string[]): boolean =>
  (oldLines.length + 1) * (newLines.length + 1) <= MAX_LCS_CELLS;

const sameLine = (line: string, oldNo: number, newNo: number): DiffOp => ({
  kind: "same",
  line,
  oldNo,
  newNo,
});

const diffLargeInputs = (
  oldLines: readonly string[],
  newLines: readonly string[],
): readonly DiffOp[] => {
  const prefix: DiffOp[] = [];
  const sharedLength = Math.min(oldLines.length, newLines.length);
  for (let i = 0; i < sharedLength && oldLines[i] === newLines[i]; i += 1) {
    prefix.push(sameLine(oldLines[i] ?? "", i + 1, i + 1));
  }

  const suffix: DiffOp[] = [];
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (
    Math.min(oldEnd, newEnd) > prefix.length &&
    oldLines[oldEnd - 1] === newLines[newEnd - 1]
  ) {
    suffix.push(sameLine(oldLines[oldEnd - 1] ?? "", oldEnd, newEnd));
    oldEnd -= 1;
    newEnd -= 1;
  }

  const oldMiddle = oldLines.slice(prefix.length, oldEnd);
  const newMiddle = newLines.slice(prefix.length, newEnd);
  const middle = canDiffExactly(oldMiddle, newMiddle)
    ? traceLcsOps(oldMiddle, newMiddle, buildLcsTable(oldMiddle, newMiddle))
    : buildFallbackDiff(oldMiddle, newMiddle);
  return [
    ...prefix,
    ...middle.map(({ oldNo, newNo, ...op }) => ({
      ...op,
      ...(oldNo !== undefined && { oldNo: prefix.length + oldNo }),
      ...(newNo !== undefined && { newNo: prefix.length + newNo }),
    })),
    ...suffix.toReversed(),
  ];
};

/** Computes a line-level diff between two source strings. */
export const diffLines = (prev: string, cur: string): readonly DiffOp[] => {
  const oldLines = prev.split("\n");
  const newLines = cur.split("\n");
  return canDiffExactly(oldLines, newLines)
    ? traceLcsOps(oldLines, newLines, buildLcsTable(oldLines, newLines))
    : diffLargeInputs(oldLines, newLines);
};

export const diffStat = (ops: readonly DiffOp[]): DiffStats => {
  let add = 0;
  let del = 0;
  for (const op of ops) {
    if (op.kind === "add") {
      add += 1;
    } else if (op.kind === "del") {
      del += 1;
    }
  }
  return { add, del };
};
