import type { CSSProperties, JSX, KeyboardEvent, Ref } from "react";

import type {
  ProblemId,
  ProblemSummary,
  StandingCell,
  StandingRow,
  Standings,
} from "@better-judge/contract";

import { FadingText } from "../../kit/display/fading-text.tsx";
import { VerdictChip, type VerdictChipTone, verdictInfo } from "../../kit/display/verdict.tsx";

type StandingsLayout = {
  readonly cellWidth: number;
  readonly hasPenalty: boolean;
  readonly isByPoints: boolean;
  readonly maxWidth: number;
  readonly minWidth: number;
  readonly penaltyWidth: number;
  readonly placeWidth: number;
};

export const standingsLayout = ({ problems, rows }: Standings): StandingsLayout => {
  const isByPoints = rows.some((row) => row.score !== undefined);
  const hasPenalty = rows.some((row) => row.penalty !== undefined);
  const cellWidth = isByPoints ? 36 : 32;
  let placeLength = 2;
  let penaltyLength = 0;
  for (const row of rows) {
    placeLength = Math.max(placeLength, row.place?.length ?? 0);
    penaltyLength = Math.max(penaltyLength, String(row.penalty ?? "").length);
  }
  const placeWidth = placeLength * 10 + 28;
  // Months of penalty minutes in a long contest do not fit the usual width.
  const penaltyWidth = Math.max(72, penaltyLength * 10 + 24);
  // Same columns and desktop gutters as the prototype.
  const tableWidth = placeWidth + 176 + 24 + problems.length * (cellWidth + 3) + 68;
  const minWidth = tableWidth + (hasPenalty ? penaltyWidth : 0);
  const maxWidth = Math.max(1088, minWidth + 48);
  return { cellWidth, hasPenalty, isByPoints, maxWidth, minWidth, penaltyWidth, placeWidth };
};

export type StandingsHeaderProps = {
  readonly problems: readonly ProblemSummary[];
  readonly variantSet: ReadonlySet<ProblemId>;
  readonly hasVariant: boolean;
  readonly isByPoints: boolean;
  readonly hasPenalty: boolean;
  readonly cellWidth: number;
  readonly isScrollX: boolean;
};

const problemHeaderTitle = (shortName: string, hasVariant: boolean, isMine: boolean): string => {
  if (!hasVariant) {
    return `Задача ${shortName}`;
  }
  return isMine ? `Задача ${shortName} · твой вариант` : `Задача ${shortName} · другой вариант`;
};

export const nameColumnClass = (isScrollX: boolean): string =>
  isScrollX
    ? "sm:sticky left-[var(--place-w)] z-[1] flex w-[132px] flex-none items-center bg-inherit px-3 sm:shadow-[1px_0_0_var(--rule)] sm:w-[176px]"
    : "sm:sticky left-[var(--place-w)] z-[1] flex w-[132px] flex-none items-center bg-inherit px-3 sm:w-auto sm:min-w-[164px] sm:flex-1";

/** Standings header: marks own-variant problems with a chip and tooltip in the header only. */
export const StandingsHeader = ({
  cellWidth,
  hasPenalty,
  hasVariant,
  isByPoints,
  isScrollX,
  problems,
  variantSet,
}: StandingsHeaderProps): JSX.Element => (
  <>
    <span className="left-0 z-1 flex w-(--place-w) flex-none items-center bg-inherit px-3 py-2.5 sm:sticky">
      №
    </span>
    <span className={`${nameColumnClass(isScrollX)} py-2.5`}>Участник</span>
    <div className="flex flex-none items-stretch px-3">
      {problems.map((problem) => {
        const isMine = variantSet.has(problem.id);
        return (
          <span
            className={`relative flex flex-none items-center justify-center leading-[38px] ${hasVariant && !isMine ? "font-normal text-faint opacity-50" : ""}`}
            key={problem.id}
            style={{ width: cellWidth + 3 }}
            title={problemHeaderTitle(problem.shortName, hasVariant, isMine)}
          >
            {hasVariant && isMine ? (
              <span
                className="inline-flex h-6 flex-none items-center justify-center rounded-[5px] bg-wash font-semibold text-ink"
                style={{ width: cellWidth }}
              >
                <span className="truncate">{problem.shortName}</span>
              </span>
            ) : (
              <span className="truncate">{problem.shortName}</span>
            )}
            {hasVariant && (
              <span className="sr-only">{` · ${isMine ? "твой вариант" : "другой вариант"}`}</span>
            )}
          </span>
        );
      })}
    </div>
    <div
      className={`right-0 z-1 flex flex-none items-stretch bg-inherit sm:sticky ${isScrollX ? "sm:shadow-[-1px_0_0_var(--rule)]" : ""}`}
    >
      <span className="flex w-[68px] flex-none items-center justify-end px-3 py-2.5 text-right">
        {isByPoints ? "Баллы" : "Решено"}
      </span>
      {hasPenalty && (
        <span
          className="flex w-(--penalty-w) flex-none items-center justify-end px-3 py-2.5 text-right"
          title="При равенстве выше участник с меньшим штрафом"
        >
          Штраф
        </span>
      )}
    </div>
  </>
);

const resolvePointsTone = (
  verdict: StandingCell["verdict"],
  score: number,
  fullScore: number | undefined,
): VerdictChipTone => {
  if (score <= 0) {
    return "zero";
  }
  // Without the maximum only the judge knows whether the score is complete: an accepted solution is, the rest is partial.
  const isComplete =
    fullScore !== undefined && fullScore > 0 ? score >= fullScore : verdict?.kind === "OK";
  return isComplete ? "OK" : "partial";
};

const PointsCell = ({
  cell,
  cellWidth,
  fullScore,
  score,
}: {
  readonly cell: StandingCell;
  readonly score: number;
  readonly fullScore: number | undefined;
  readonly cellWidth: number;
}): JSX.Element => {
  const verdictMeta = cell.verdict === undefined ? undefined : verdictInfo(cell.verdict);
  const tone = resolvePointsTone(cell.verdict, score, fullScore);
  const title = verdictMeta === undefined ? String(score) : `${verdictMeta.ru} · ${score}`;
  return (
    <VerdictChip className="min-w-0 px-0" style={{ width: cellWidth }} title={title} tone={tone}>
      {score}
    </VerdictChip>
  );
};

const renderStandingCell = (
  cell: StandingCell | undefined,
  { cellWidth, isByPoints }: Pick<StandingsLayout, "cellWidth" | "isByPoints">,
  fullScore: number | undefined,
): JSX.Element => {
  if (cell === undefined) {
    return <span className="h-6 flex-none" style={{ width: cellWidth }} />;
  }
  if (isByPoints && cell.score !== undefined) {
    return (
      <PointsCell cell={cell} cellWidth={cellWidth} fullScore={fullScore} score={cell.score} />
    );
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

const rowStyle = (isCurrentUser: boolean, isStuck: boolean): CSSProperties => {
  const base = isCurrentUser ? "var(--wash)" : "var(--paper)";
  return {
    backgroundColor: base,
    ["--flash-base" as string]: base,
    ...(isStuck && { top: "calc(var(--header-h, 61px) + var(--thead-h, 39px))", bottom: 0 }),
  };
};

const rowClass = (opts: {
  readonly isCurrentUser: boolean;
  readonly isClickable: boolean;
  readonly isStuck: boolean;
}): string =>
  [
    "bj-row flex items-stretch border-b border-rule text-subhead sm:text-body",
    opts.isCurrentUser && "font-semibold",
    opts.isClickable && "cursor-pointer",
    opts.isStuck && "sticky z-10",
  ]
    .filter(Boolean)
    .join(" ");

export type StandingsRowViewProps = {
  readonly row: StandingRow;
  readonly problems: readonly ProblemSummary[];
  readonly isByPoints: boolean;
  readonly hasPenalty: boolean;
  readonly cellWidth: number;
  readonly isScrollX: boolean;
  readonly onClick?: (() => void) | undefined;
  readonly title?: string | undefined;
  readonly isStuck?: boolean;
  readonly ref?: Ref<HTMLDivElement>;
};

const rowInteractiveProps = (onClick: (() => void) | undefined) => {
  if (onClick === undefined) {
    return {};
  }
  return {
    onClick,
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      if (!(event.key === "Enter" || event.key === " ")) {
        return;
      }
      event.preventDefault();
      onClick();
    },
    role: "button" as const,
    tabIndex: 0,
  };
};

/** Standings row without variant cell dimming (prototype default behaviour). */
export const StandingsRowView = ({
  cellWidth,
  hasPenalty,
  isByPoints,
  isScrollX,
  isStuck = false,
  onClick,
  problems,
  ref,
  row,
  title,
}: StandingsRowViewProps): JSX.Element => {
  const cellMap = new Map<ProblemId, StandingCell>();
  for (const cell of row.cells) {
    cellMap.set(cell.problemId, cell);
  }
  const totalValue = isByPoints ? (row.score ?? 0) : (row.solved ?? 0);

  return (
    // The element sticks to both edges: the browser pins it under the header or at the bottom while it is out of view.
    <div
      className={rowClass({
        isClickable: onClick !== undefined,
        isCurrentUser: row.isCurrentUser,
        isStuck,
      })}
      ref={ref}
      style={rowStyle(row.isCurrentUser, isStuck)}
      title={title}
      {...rowInteractiveProps(onClick)}
    >
      <span className="left-0 z-1 flex w-(--place-w) flex-none items-center bg-inherit px-3 py-3.5 font-semibold whitespace-nowrap text-muted sm:sticky">
        {row.place ?? ""}
      </span>
      <span className={`${nameColumnClass(isScrollX)} py-3.5`} title={row.displayName}>
        <FadingText className="min-w-0">{row.displayName}</FadingText>
      </span>
      <div className="flex flex-none items-stretch px-3">
        {problems.map((problem) => (
          <div
            className="flex flex-none items-center justify-center"
            key={problem.id}
            style={{ width: cellWidth + 3 }}
          >
            {renderStandingCell(
              cellMap.get(problem.id),
              { cellWidth, isByPoints },
              problem.fullScore,
            )}
          </div>
        ))}
      </div>
      <div
        className={`right-0 z-1 flex flex-none items-stretch bg-inherit sm:sticky ${isScrollX ? "sm:shadow-[-1px_0_0_var(--rule)]" : ""}`}
      >
        <span className="flex w-[68px] flex-none items-center justify-end px-3 py-3.5 text-right font-semibold">
          {totalValue}
        </span>
        {hasPenalty && (
          <span className="flex w-(--penalty-w) flex-none items-center justify-end px-3 py-3.5 text-right font-normal text-muted">
            {row.penalty ?? ""}
          </span>
        )}
      </div>
    </div>
  );
};
