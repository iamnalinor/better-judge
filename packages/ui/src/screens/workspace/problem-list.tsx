import type { JSX } from "react";

import type { ProblemId, ProblemSummary, RunSummary } from "@better-judge/contract";

import { isTransitionalVerdict, VerdictChip } from "../../kit/display/verdict.tsx";
import { Spinner } from "../../kit/primitives/icons.tsx";
import { nonBreakingHyphen } from "../parts/format.ts";
import { verdictShortLabel, verdictTooltip } from "../parts/verdict-format.ts";

export type ProblemItemProps = {
  readonly problem: ProblemSummary;
  readonly isCurrent: boolean;
  readonly latestRun?: RunSummary;
  readonly onPick: (id: ProblemId) => void;
  readonly dense?: boolean;
};

const problemDisplayTitle = (problem: ProblemSummary): string =>
  problem.title !== undefined && problem.title.length > 0 ? problem.title : problem.shortName;

const RowVerdictBadge = ({
  latestRun,
}: {
  readonly latestRun?: RunSummary;
}): JSX.Element | null => {
  if (latestRun === undefined) {
    return null;
  }
  if (isTransitionalVerdict(latestRun.verdict)) {
    return (
      <span className="flex h-6 min-w-8 items-center justify-center text-muted">
        <Spinner size={14} />
        <span className="sr-only">проверяется</span>
      </span>
    );
  }
  return (
    <VerdictChip
      title={verdictTooltip(latestRun)}
      tone={latestRun.verdict.kind === "PT" ? "partial" : latestRun.verdict.kind}
      verdict={latestRun.verdict}
    >
      {latestRun.verdict.kind === "PT" && latestRun.score !== undefined
        ? `${latestRun.score}/100`
        : verdictShortLabel(latestRun)}
    </VerdictChip>
  );
};

export const ProblemRow = ({
  dense = true,
  isCurrent,
  latestRun,
  onPick,
  problem,
}: ProblemItemProps): JSX.Element => {
  const titleText = problemDisplayTitle(problem);
  return (
    <button
      aria-current={isCurrent ? "true" : undefined}
      className="hov bj-press flex w-full items-center gap-3 border-0 border-b border-rule pr-4 pl-5 text-left text-subhead not-disabled:hover:bg-wash"
      onClick={() => {
        onPick(problem.id);
      }}
      style={{ minHeight: dense ? 48 : 56, background: isCurrent ? "var(--wash)" : "transparent" }}
      type="button"
    >
      <span className="pno inline-flex h-6 min-w-[26px] flex-none items-center justify-center rounded-[5px] border border-rule2 px-1.5 text-caption font-semibold text-ink">
        {problem.shortName}
      </span>
      <span className="line-clamp-2 min-w-0 flex-1 text-ink" title={titleText}>
        {nonBreakingHyphen(titleText)}
      </span>
      <RowVerdictBadge {...(latestRun !== undefined && { latestRun })} />
    </button>
  );
};

const RailGlyph = ({
  latestRun,
  shortName,
}: {
  readonly shortName: string;
  readonly latestRun?: RunSummary;
}): JSX.Element => {
  if (latestRun === undefined) {
    return (
      <span className="pno inline-flex size-7 flex-none items-center justify-center rounded-[5px] border border-rule2 text-caption font-semibold text-ink">
        {shortName}
      </span>
    );
  }
  if (isTransitionalVerdict(latestRun.verdict)) {
    return <Spinner size={14} />;
  }
  return (
    <VerdictChip
      className="size-7 min-w-0 px-0 font-semibold"
      tone={latestRun.verdict.kind === "PT" ? "partial" : latestRun.verdict.kind}
      verdict={latestRun.verdict}
    >
      {shortName}
    </VerdictChip>
  );
};

const railStateText = (latestRun: RunSummary | undefined): string => {
  if (latestRun === undefined) {
    return "не отправлена";
  }
  return isTransitionalVerdict(latestRun.verdict) ? "проверяется" : verdictTooltip(latestRun);
};

export type RailItemProps = {
  readonly problem: ProblemSummary;
  readonly isCurrent: boolean;
  readonly latestRun?: RunSummary;
  readonly onPick: (id: ProblemId) => void;
  readonly horizontal?: boolean;
};

export const RailItem = ({
  horizontal = false,
  isCurrent,
  latestRun,
  onPick,
  problem,
}: RailItemProps): JSX.Element => {
  const titleText = problemDisplayTitle(problem);
  return (
    <button
      aria-current={isCurrent ? "true" : undefined}
      aria-label={`${problem.shortName}. ${titleText}: ${railStateText(latestRun)}`}
      className={`bj-press flex flex-none items-center justify-center border-0 ${horizontal ? "size-11 rounded-md" : "h-12 w-full border-b border-rule"} ${isCurrent ? "bg-wash" : "bg-transparent not-disabled:hover:bg-wash"}`}
      onClick={() => {
        onPick(problem.id);
      }}
      title={`${problem.shortName}. ${titleText}`}
      type="button"
    >
      <RailGlyph shortName={problem.shortName} {...(latestRun !== undefined && { latestRun })} />
    </button>
  );
};
