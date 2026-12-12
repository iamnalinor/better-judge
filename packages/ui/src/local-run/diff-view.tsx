import { type JSX, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";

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

const WINDOW_SIZE = 48;
const OVERSCAN = 12;

/** Renders a line-by-line diff between expected output (−) and actual program output (+). */
export const DiffView = ({ actual, className = "", expected }: DiffViewProps): JSX.Element => {
  const rows = useMemo(() => diffText(expected, actual), [expected, actual]);
  const stat = useMemo(() => diffStat(rows), [rows]);

  const [firstVisible, setFirstVisible] = useState(0);
  const viewportRef = useRef<HTMLOListElement>(null);
  const syncScroll = useCallback(() => {
    const list = viewportRef.current;
    setFirstVisible(
      list !== null && rows.length > WINDOW_SIZE && list.scrollHeight > 0
        ? Math.floor((list.scrollTop / list.scrollHeight) * rows.length)
        : 0,
    );
  }, [rows.length]);

  // A shorter diff can clamp scrollTop without firing a scroll event before the next render.
  useLayoutEffect(syncScroll, [syncScroll]);

  const start = Math.max(0, Math.min(firstVisible - OVERSCAN, rows.length - WINDOW_SIZE));
  const end = Math.min(start + WINDOW_SIZE, rows.length);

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
      <ol
        className="m-0 max-h-56 list-none overflow-auto p-0 font-mono text-caption/5 [overflow-anchor:none]"
        onScroll={syncScroll}
        ref={viewportRef}
      >
        <li aria-hidden="true" style={{ height: `${start}lh` }} />
        {rows.slice(start, end).map((row, rowIndex) => (
          <li
            aria-posinset={start + rowIndex + 1}
            aria-setsize={rows.length}
            className={`grid h-lh grid-cols-[2rem_2rem_1rem_minmax(0,1fr)] px-2 whitespace-pre ${ROW_CLASS[row.kind]}`}
            key={`${row.prevLine}-${row.curLine}`}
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
          </li>
        ))}
        <li aria-hidden="true" style={{ height: `${rows.length - end}lh` }} />
      </ol>
    </div>
  );
};
