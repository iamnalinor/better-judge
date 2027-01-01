import type { CSSProperties, JSX, KeyboardEvent, Ref } from "react";

import type { ProblemId, ProblemSummary, StandingCell, StandingRow } from "@better-judge/contract";

import type { StandingsLayout } from "./standings-layout.ts";

import { type Messages, useMessages } from "../../i18n/messages.ts";
import { FadingText } from "../../kit/display/fading-text.tsx";
import { VerdictChip, type VerdictChipTone, verdictInfo } from "../../kit/display/verdict.tsx";

export type StandingsHeaderProps = {
  readonly problems: readonly ProblemSummary[];
  readonly variantSet: ReadonlySet<ProblemId>;
  readonly hasVariant: boolean;
  readonly isByPoints: boolean;
  readonly hasPenalty: boolean;
  readonly cellWidth: number;
  readonly isScrollX: boolean;
};

const problemHeaderTitle = (
  m: Messages,
  shortName: string,
  { hasVariant, isMine }: { readonly hasVariant: boolean; readonly isMine: boolean },
): string => {
  if (!hasVariant) {
    return m.problemName(shortName);
  }
  return isMine ? m.ownProblem(shortName) : m.otherProblem(shortName);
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
}: StandingsHeaderProps): JSX.Element => {
  const m = useMessages();
  return (
    <>
      <span className="left-0 z-1 flex w-(--place-w) flex-none items-center bg-inherit px-3 py-2.5 sm:sticky">
        {m.numberSign}
      </span>
      <span className={`${nameColumnClass(isScrollX)} py-2.5`}>{m.participant}</span>
      <div className="flex flex-none items-stretch px-3">
        {problems.map((problem) => {
          const isMine = variantSet.has(problem.id);
          return (
            <span
              className={`relative flex flex-none items-center justify-center leading-[38px] ${hasVariant && !isMine ? "font-normal text-faint opacity-50" : ""}`}
              key={problem.id}
              style={{ width: cellWidth + 3 }}
              title={problemHeaderTitle(m, problem.shortName, { hasVariant, isMine })}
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
                <span className="sr-only">{` · ${isMine ? m.ownVariant : m.otherVariant}`}</span>
              )}
            </span>
          );
        })}
      </div>
      <div
        className={`right-0 z-1 flex flex-none items-stretch bg-inherit sm:sticky ${isScrollX ? "sm:shadow-[-1px_0_0_var(--rule)]" : ""}`}
      >
        <span className="flex w-[68px] flex-none items-center justify-end px-3 py-2.5 text-right">
          {isByPoints ? m.score : m.solved}
        </span>
        {hasPenalty && (
          <span
            className="flex w-(--penalty-w) flex-none items-center justify-end px-3 py-2.5 text-right"
            title={m.penaltyRule}
          >
            {m.penalty}
          </span>
        )}
      </div>
    </>
  );
};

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
  const m = useMessages();
  const verdictMeta = cell.verdict === undefined ? undefined : verdictInfo(cell.verdict, m);
  const tone = resolvePointsTone(cell.verdict, score, fullScore);
  const title =
    verdictMeta === undefined ? m.number(score) : `${verdictMeta.label} · ${m.number(score)}`;
  return (
    <VerdictChip className="min-w-0 px-0" style={{ width: cellWidth }} title={title} tone={tone}>
      {m.number(score)}
    </VerdictChip>
  );
};

const renderStandingCell = (
  m: Messages,
  cell: StandingCell | undefined,
  {
    cellWidth,
    isByPoints,
    fullScore,
  }: Pick<StandingsLayout, "cellWidth" | "isByPoints"> & { readonly fullScore: number | undefined },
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
  const meta = verdictInfo(cell.verdict, m);
  const title =
    cell.verdict.kind === "PT" && cell.score !== undefined
      ? `${meta.label} · ${m.number(cell.score)}`
      : meta.label;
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
  const m = useMessages();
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
            {renderStandingCell(m, cellMap.get(problem.id), {
              cellWidth,
              isByPoints,
              fullScore: problem.fullScore,
            })}
          </div>
        ))}
      </div>
      <div
        className={`right-0 z-1 flex flex-none items-stretch bg-inherit sm:sticky ${isScrollX ? "sm:shadow-[-1px_0_0_var(--rule)]" : ""}`}
      >
        <span className="flex w-[68px] flex-none items-center justify-end px-3 py-3.5 text-right font-semibold">
          {m.number(totalValue)}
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
