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

/** Computes a line-level diff between two source strings. */
export const diffLines = (prev: string, cur: string): readonly DiffOp[] => {
  const oldLines = prev.split("\n");
  const newLines = cur.split("\n");
  return oldLines.length * newLines.length > MAX_LCS_CELLS
    ? buildFallbackDiff(oldLines, newLines)
    : traceLcsOps(oldLines, newLines, buildLcsTable(oldLines, newLines));
};

export const diffStat = (prev: string, cur: string): DiffStats => {
  const ops = diffLines(prev, cur);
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
