import type { JSX } from "react";

export type TestDataCellInput = {
  readonly input: string;
  readonly expected?: string;
  readonly got: null | string;
  readonly signal?: string;
};

export type DataCellsProps = {
  readonly data: TestDataCellInput;
  readonly size?: "md" | "sm";
};

type Tone = "" | "bad" | "ok";
type CellLine = { readonly text: string; readonly tone: Tone };
type DataCell = {
  readonly title: string;
  readonly lines: readonly CellLine[];
  readonly whole: Tone;
  readonly note?: string;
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

const buildCells = (data: TestDataCellInput): readonly DataCell[] => {
  const hasExpected = data.expected !== undefined;
  const expectedLines = hasExpected ? data.expected.split("\n") : null;
  const gotLines = data.got === null ? null : data.got.split("\n");

  const cells: DataCell[] = [makeCell("Ввод", data.input.split("\n"), { other: null, tone: "" })];

  if (expectedLines !== null) {
    cells.push(makeCell("Ожидается", expectedLines, { other: gotLines, tone: "ok" }));
  }

  if (data.got === null) {
    cells.push({
      title: "Получено",
      lines: [],
      whole: "bad",
      note: data.signal ?? "Ошибка выполнения",
    });
  } else if (data.got.length === 0) {
    const hasExpectedOutput = expectedLines?.some((line) => line.trimEnd().length > 0) === true;
    cells.push({
      title: "Получено",
      lines: [],
      whole: hasExpectedOutput ? "bad" : "",
      note: "Нет вывода",
    });
  } else {
    cells.push(makeCell("Получено", gotLines ?? [], { other: expectedLines, tone: "bad" }));
  }

  return cells;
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

/** Stacked input / expected / received data boxes with line-level diff tinting. */
export const DataCells = ({ data, size = "sm" }: DataCellsProps): JSX.Element => {
  const cells = buildCells(data);
  return (
    <div className="grid grid-cols-1 gap-2.5">
      {cells.map((cell) => (
        <div className="min-w-0" key={cell.title}>
          <div
            className={`mb-1.5 ${size === "md" ? "text-footnote text-muted" : "text-caption text-faint"}`}
          >
            {cell.title}
          </div>
          <div
            className={`overflow-auto rounded-md bg-wash2 font-mono ${size === "md" ? "max-h-[242px] py-3 text-footnote leading-[22px]" : "max-h-[148px] py-2 text-footnote leading-[21px]"} ${WHOLE_TONE_CLASS[cell.whole]}`}
          >
            {cell.note === undefined ? (
              cell.lines.map((line, lineIndex) => (
                <div
                  className={`px-3 whitespace-pre ${LINE_TONE_CLASS[line.tone]}`}
                  // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed lines of one snapshot
                  key={lineIndex}
                >
                  {cell.lines.length > 1 && (
                    <span className="inline-block w-6 pr-2.5 text-right text-faint select-none">
                      {lineIndex + 1}
                    </span>
                  )}
                  {line.text.length > 0 ? line.text : " "}
                </div>
              ))
            ) : (
              <div className="px-3 font-sans text-footnote">{cell.note}</div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};
