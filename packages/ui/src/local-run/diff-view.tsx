import { type JSX, useMemo } from "react";

import { type DiffRowKind, diffStat, diffText } from "./diff.ts";

export type DiffViewProps = {
  readonly expected: string;
  readonly actual: string;
  readonly className?: string;
};

const ROW_CLASS: Readonly<Record<DiffRowKind, string>> = {
  same: "text-ink",
  del: "bg-ok-bg text-ok",
  add: "bg-bad-bg text-bad",
};

const MARKER: Readonly<Record<DiffRowKind, string>> = {
  same: " ",
  del: "−",
  add: "+",
};

const HIGHLIGHT_CLASS: Readonly<Record<DiffRowKind, string>> = {
  same: "",
  del: "bj-tone-ok rounded-xs font-semibold",
  add: "bj-tone-bad rounded-xs font-semibold",
};

/** Renders a line-by-line diff between expected output (−) and actual program output (+). */
export const DiffView = ({ actual, className = "", expected }: DiffViewProps): JSX.Element => {
  const rows = useMemo(() => diffText(expected, actual), [expected, actual]);
  const stat = useMemo(() => diffStat(rows), [rows]);

  return (
    <div
      aria-label="Сравнение вывода"
      className={`overflow-hidden rounded-md border border-rule bg-card ${className}`.trim()}
      role="region"
    >
      <div className="flex items-center justify-between border-b border-rule bg-wash2 px-3 py-1.5 text-caption text-muted">
        <span>Дифф (ожидалось / получено)</span>
        <span className="flex gap-2 tabular-nums">
          <span className="text-ok">−{stat.removed}</span>
          <span className="text-bad">+{stat.added}</span>
        </span>
      </div>
      <div className="max-h-56 overflow-auto py-1.5 font-mono text-caption/5">
        {rows.map((row, rowIndex) => (
          <div
            className={`grid grid-cols-[2rem_2rem_1rem_minmax(0,1fr)] px-2 whitespace-pre ${ROW_CLASS[row.kind]}`}
            // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed diff snapshot rows
            key={rowIndex}
          >
            <span className="pr-1.5 text-right text-faint tabular-nums select-none">
              {row.prevLine ?? ""}
            </span>
            <span className="pr-1.5 text-right text-faint tabular-nums select-none">
              {row.curLine ?? ""}
            </span>
            <span className="select-none">
              <span aria-hidden="true">{MARKER[row.kind]}</span>
              {row.kind !== "same" && (
                <span className="sr-only">{row.kind === "del" ? "Удалено" : "Добавлено"}</span>
              )}
            </span>
            <span>
              {row.segments.map((segment, segIndex) =>
                segment.text.length === 0 ? null : (
                  <span
                    className={segment.highlight ? HIGHLIGHT_CLASS[row.kind] : undefined}
                    // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed segments within one row
                    key={segIndex}
                  >
                    {segment.text}
                  </span>
                ),
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
