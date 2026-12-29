import { type JSX, type RefObject, useLayoutEffect, useRef, useState } from "react";

import { type Messages, useMessages } from "../../i18n/messages.ts";

export type TestDataCellInput = {
  readonly input: string;
  readonly expected?: string;
  readonly got: null | string;
  /** One or both compared streams are still previews or unavailable. */
  readonly isComparisonIncomplete?: boolean;
  readonly signal?: string;
};

export type DataCellsProps = {
  readonly data: TestDataCellInput;
  readonly size?: "md" | "sm";
  readonly layout?: "column" | "row";
};

type Tone = "" | "bad" | "ok";
type CellLine = { readonly text: string; readonly tone: Tone };
type DataCell = {
  readonly title: string;
  readonly lines: readonly CellLine[];
  readonly whole: Tone;
  readonly note?: string;
  /** Placeholder note for a legitimately empty value, shown grey rather than as a state. */
  readonly isPlaceholder?: boolean;
};

const makeCell = (
  title: string,
  lines: readonly string[],
  comparison: { readonly other: null | readonly string[]; readonly tone: Tone },
): DataCell => {
  const diff = lines.map(
    (line, idx) =>
      comparison.tone !== "" &&
      comparison.other !== null &&
      line.trimEnd() !== (comparison.other[idx] ?? "").trimEnd(),
  );
  const isAllDifferent = diff.length > 0 && diff.every(Boolean);
  const isMultiline = lines.length > 1;
  return {
    title,
    lines: lines.map((text, idx) => ({
      text,
      tone: isMultiline && !isAllDifferent && diff[idx] === true ? comparison.tone : "",
    })),
    whole: isAllDifferent ? comparison.tone : "",
  };
};

const emptyCell = (m: Messages, title: string, whole: Tone = ""): DataCell => ({
  title,
  lines: [],
  whole,
  note: m.empty,
  isPlaceholder: true,
});

const buildReceivedCell = (
  m: Messages,
  data: TestDataCellInput,
  other: null | readonly string[],
): DataCell => {
  if (data.got === null) {
    const isUnavailable = data.isComparisonIncomplete === true && data.signal === undefined;
    return {
      title: m.actual,
      lines: [],
      whole: isUnavailable ? "" : "bad",
      note: isUnavailable ? m.outputMissing : (data.signal ?? m.runtimeError),
    };
  }
  if (data.got.length === 0) {
    const hasExpectedOutput = other?.some((line) => line.trimEnd().length > 0) === true;
    return emptyCell(m, m.actual, hasExpectedOutput ? "bad" : "");
  }
  return makeCell(m.actual, data.got.split("\n"), { other, tone: "bad" });
};

const buildCells = (m: Messages, data: TestDataCellInput): readonly DataCell[] => {
  const expectedLines = data.expected?.split("\n");
  const input: DataCell =
    data.input.length === 0
      ? emptyCell(m, m.input)
      : makeCell(m.input, data.input.split("\n"), { other: null, tone: "" });
  const canCompare = data.isComparisonIncomplete !== true;
  const received = buildReceivedCell(m, data, canCompare ? (expectedLines ?? null) : null);

  if (expectedLines === undefined) {
    return [input, received];
  }
  const expected = makeCell(m.expected, expectedLines, {
    other: canCompare ? (data.got?.split("\n") ?? null) : null,
    tone: "ok",
  });
  return [input, expected, received];
};

const LINE_TONE_CLASS: Readonly<Record<Tone, string>> = {
  "": "",
  ok: "bj-tone-ok",
  bad: "bj-tone-bad",
};

const WHOLE_TONE_CLASS: Readonly<Record<Tone, string>> = {
  "": "",
  ok: "bj-tone-ok-text",
  bad: "bj-tone-bad-text",
};

const ROW_GAP = ["gap-2", "sm:gap-3"] as const;
const COLUMN_GAP = "gap-2.5";
const MIN_CELL_WIDTH = 72;

const toPx = (value: string): number => Number(value.replace("px", ""));

/** Natural width of every cell, measured with its label and box shrunk to their content. */
const measureWidths = (grid: HTMLDivElement): readonly number[] => {
  const pairs = [...grid.children].map(
    (cell) => [cell.firstElementChild, cell.lastElementChild] as const,
  );
  const boxes = pairs.flatMap(([label, box]) =>
    label instanceof HTMLElement && box instanceof HTMLElement ? [[label, box] as const] : [],
  );
  for (const [label, box] of boxes) {
    label.style.width = "max-content";
    box.style.width = "max-content";
  }
  const widths = boxes.map(([label, box]) => {
    const inner = box.firstElementChild ?? box;
    const { paddingLeft, paddingRight } = getComputedStyle(inner);
    const scrollbar = box.offsetWidth - box.clientWidth;
    const textWidth = Math.max(box.scrollWidth + scrollbar, box.getBoundingClientRect().width);
    return Math.max(
      textWidth,
      label.getBoundingClientRect().width + toPx(paddingLeft) + toPx(paddingRight),
      MIN_CELL_WIDTH,
    );
  });
  for (const [label, box] of boxes) {
    label.style.width = "";
    box.style.width = "";
  }
  return widths;
};

/** Column template when every cell fits side by side at its natural width, otherwise undefined (stacked). */
const useRowColumns = (
  gridRef: RefObject<HTMLDivElement | null>,
  layout: "column" | "row",
  signature: string,
): string | undefined => {
  const [columns, setColumns] = useState<string>();
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (grid === null || layout === "column") {
      return;
    }
    let widths: readonly number[] = [];
    let measuredWidth = 0;
    const update = (): void => {
      measuredWidth = grid.getBoundingClientRect().width;
      // Test the row's responsive gap even when the cells are stacked.
      const isStacked = grid.classList.contains(COLUMN_GAP);
      if (isStacked) {
        grid.classList.remove(COLUMN_GAP);
        grid.classList.add(...ROW_GAP);
      }
      const gap = toPx(getComputedStyle(grid).columnGap);
      if (isStacked) {
        grid.classList.remove(...ROW_GAP);
        grid.classList.add(COLUMN_GAP);
      }
      const required = widths.reduce((total, width) => total + width, gap * (widths.length - 1));
      setColumns(
        measuredWidth >= required
          ? widths.map((width) => `minmax(${width}px, 1fr)`).join(" ")
          : undefined,
      );
    };
    const measure = (): void => {
      widths = measureWidths(grid);
      update();
    };
    measure();
    const observer =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(([entry]) => {
            if (entry !== undefined && entry.contentRect.width !== measuredWidth) {
              update();
            }
          })
        : null;
    observer?.observe(grid);
    globalThis.addEventListener("resize", update);
    const fonts = "fonts" in document ? document.fonts : null;
    fonts?.addEventListener("loadingdone", measure);
    return () => {
      observer?.disconnect();
      globalThis.removeEventListener("resize", update);
      fonts?.removeEventListener("loadingdone", measure);
    };
  }, [gridRef, layout, signature]);
  return columns;
};

const DataCellBox = ({
  cell,
  size,
}: {
  readonly cell: DataCell;
  readonly size: "md" | "sm";
}): JSX.Element => (
  <div className="min-w-0">
    <div
      className={`mb-1.5 ${size === "md" ? "text-footnote text-muted" : "text-caption text-faint"}`}
    >
      {cell.title}
    </div>
    <div
      className={`max-h-[148px] overflow-auto rounded-md py-2 ${size === "md" ? "max-h-[242px] py-3 text-[14px] leading-[22px]" : "bj-code-font"} bg-wash2 ${WHOLE_TONE_CLASS[cell.whole]}`}
      style={{ fontFamily: "var(--mono)" }}
    >
      {cell.note === undefined ? (
        cell.lines.map((line, lineIndex) => (
          <div
            className={`px-3 whitespace-pre ${LINE_TONE_CLASS[line.tone]}`}
            // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed lines of one snapshot
            key={lineIndex}
          >
            {line.text.length > 0 ? line.text : " "}
          </div>
        ))
      ) : (
        <div
          className={`px-3 font-sans text-footnote ${cell.isPlaceholder === true ? "text-muted" : ""}`.trim()}
        >
          {cell.note}
        </div>
      )}
    </div>
  </div>
);

/** Input / expected / received data boxes with line-level diff tinting: side by side when they fit. */
export const DataCells = ({ data, layout = "row", size = "sm" }: DataCellsProps): JSX.Element => {
  const m = useMessages();
  const cells = buildCells(m, data);
  const gridRef = useRef<HTMLDivElement>(null);
  const columns = useRowColumns(
    gridRef,
    layout,
    `${data.input}\0${data.expected ?? ""}\0${data.got ?? ""}\0${data.signal ?? ""}\0${size}`,
  );
  const isRow = layout === "row" && columns !== undefined;
  return (
    <div
      className={isRow ? `grid ${ROW_GAP.join(" ")}` : `grid grid-cols-1 ${COLUMN_GAP}`}
      ref={gridRef}
      style={isRow ? { gridTemplateColumns: columns } : undefined}
    >
      {cells.map((cell) => (
        <DataCellBox cell={cell} key={cell.title} size={size} />
      ))}
    </div>
  );
};
