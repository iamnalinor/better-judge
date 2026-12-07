import type { CSSProperties, JSX } from "react";

import type { ProblemId, ProblemSummary, StandingCell, StandingRow } from "@better-judge/contract";

import { VerdictChip, verdictInfo } from "../../kit/display/verdict.tsx";

export type StandingsHeaderProps = {
  readonly problems: readonly ProblemSummary[];
  readonly variantSet: ReadonlySet<ProblemId>;
  readonly hasVariant: boolean;
  readonly isByPoints: boolean;
  readonly hasPenalty: boolean;
  readonly cellWidth: number;
  readonly placeWidth: number;
};

const problemHeaderTitle = (shortName: string, hasVariant: boolean, isMine: boolean): string => {
  if (!hasVariant) {
    return `Задача ${shortName}`;
  }
  return isMine ? `Задача ${shortName} · твой вариант` : `Задача ${shortName} · другой вариант`;
};

/** Standings header: marks own-variant problems with a chip and tooltip in the header only. */
export const StandingsHeader = ({
  cellWidth,
  hasPenalty,
  hasVariant,
  isByPoints,
  placeWidth,
  problems,
  variantSet,
}: StandingsHeaderProps): JSX.Element => (
  <div className="flex items-stretch border-b border-[color-mix(in_srgb,var(--ink)_40%,transparent)] bg-paper text-footnote font-semibold text-muted">
    <span className="flex flex-none items-center px-3 py-2.5" style={{ width: placeWidth }}>
      №
    </span>
    <span className="flex min-w-44 flex-1 items-center px-3 py-2.5">Участник</span>
    <div className="flex flex-none items-stretch px-3">
      {problems.map((problem) => {
        const isMine = variantSet.has(problem.id);
        return (
          <span
            className={`flex flex-none items-center justify-center leading-[38px] ${hasVariant && !isMine ? "font-normal text-faint opacity-50" : ""}`}
            key={problem.id}
            style={{ width: cellWidth + 3 }}
            title={problemHeaderTitle(problem.shortName, hasVariant, isMine)}
          >
            {hasVariant && isMine ? (
              <span
                className="inline-flex h-6 flex-none items-center justify-center rounded-[5px] bg-wash font-semibold text-ink"
                style={{ width: cellWidth }}
              >
                {problem.shortName}
              </span>
            ) : (
              problem.shortName
            )}
            {hasVariant && (
              <span className="sr-only">{` · ${isMine ? "твой вариант" : "другой вариант"}`}</span>
            )}
          </span>
        );
      })}
    </div>
    <div className="flex flex-none items-stretch">
      <span className="flex w-17 flex-none items-center justify-end px-3 py-2.5 text-right">
        {isByPoints ? "Баллы" : "Решено"}
      </span>
      {hasPenalty && (
        <span
          className="flex w-[72px] flex-none items-center justify-end px-3 py-2.5 text-right"
          title="При равенстве выше участник с меньшим штрафом"
        >
          Штраф
        </span>
      )}
    </div>
  </div>
);

const resolvePointsTone = (
  verdict: StandingCell["verdict"],
  score: number,
): "OK" | "partial" | "zero" => {
  if (verdict?.kind === "OK") {
    return "OK";
  }
  return score > 0 ? "partial" : "zero";
};

const PointsCell = ({
  cell,
  cellWidth,
  score,
}: {
  readonly cell: StandingCell;
  readonly score: number;
  readonly cellWidth: number;
}): JSX.Element => {
  const verdictMeta = cell.verdict === undefined ? undefined : verdictInfo(cell.verdict);
  const tone = resolvePointsTone(cell.verdict, score);
  const title = verdictMeta === undefined ? String(score) : `${verdictMeta.ru} · ${score}`;
  return (
    <VerdictChip className="min-w-0 px-0" style={{ width: cellWidth }} title={title} tone={tone}>
      {score}
    </VerdictChip>
  );
};

const renderStandingCell = (
  cell: StandingCell | undefined,
  isByPoints: boolean,
  cellWidth: number,
): JSX.Element => {
  if (cell === undefined) {
    return <span className="h-6 flex-none" style={{ width: cellWidth }} />;
  }
  if (isByPoints && cell.score !== undefined) {
    return <PointsCell cell={cell} cellWidth={cellWidth} score={cell.score} />;
  }
  if (cell.verdict === undefined) {
    return <span className="h-6 flex-none" style={{ width: cellWidth }} />;
  }
  const meta = verdictInfo(cell.verdict);
  const title =
    cell.verdict.kind === "PT" && cell.score !== undefined ? `${meta.ru} · ${cell.score}` : meta.ru;
  return (
    <VerdictChip
      className="min-w-0 px-0"
      style={{ width: cellWidth }}
      title={title}
      verdict={cell.verdict}
    >
      {meta.code}
    </VerdictChip>
  );
};

export type StandingsRowViewProps = {
  readonly row: StandingRow;
  readonly problems: readonly ProblemSummary[];
  readonly isByPoints: boolean;
  readonly hasPenalty: boolean;
  readonly cellWidth: number;
  readonly placeWidth: number;
};

/** Standings row without variant cell dimming (prototype default behaviour). */
export const StandingsRowView = ({
  cellWidth,
  hasPenalty,
  isByPoints,
  placeWidth,
  problems,
  row,
}: StandingsRowViewProps): JSX.Element => {
  const cellMap = new Map<ProblemId, StandingCell>();
  for (const cell of row.cells) {
    cellMap.set(cell.problemId, cell);
  }
  const totalValue = isByPoints ? (row.score ?? 0) : (row.solved ?? 0);

  return (
    <div
      className={`flex items-stretch border-b border-rule text-subhead sm:text-body ${row.isCurrentUser ? "bg-wash font-semibold" : "bg-paper"}`}
      style={
        { "--flash-base": row.isCurrentUser ? "var(--wash)" : "var(--paper)" } as CSSProperties
      }
    >
      <span
        className="flex flex-none items-center px-3 py-3.5 font-semibold whitespace-nowrap text-muted tabular-nums"
        style={{ width: placeWidth }}
      >
        {row.place ?? ""}
      </span>
      <span
        className="flex min-w-44 flex-1 items-center px-3 py-3.5 text-ink"
        title={row.displayName}
      >
        <span className="min-w-0 truncate">{row.displayName}</span>
      </span>
      <div className="flex flex-none items-stretch px-3">
        {problems.map((problem) => (
          <div
            className="flex flex-none items-center justify-center"
            key={problem.id}
            style={{ width: cellWidth + 3 }}
          >
            {renderStandingCell(cellMap.get(problem.id), isByPoints, cellWidth)}
          </div>
        ))}
      </div>
      <div className="flex flex-none items-stretch">
        <span className="flex w-17 flex-none items-center justify-end px-3 py-3.5 text-right font-semibold text-ink tabular-nums">
          {totalValue}
        </span>
        {hasPenalty && (
          <span className="flex w-[72px] flex-none items-center justify-end px-3 py-3.5 text-right font-normal text-muted tabular-nums">
            {row.penalty ?? ""}
          </span>
        )}
      </div>
    </div>
  );
};
