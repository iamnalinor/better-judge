import type { JSX } from "react";

import type { ProblemId, ProblemSummary } from "@better-judge/contract";

import { FadingText } from "../../kit/display/fading-text.tsx";
import { isTransitionalVerdict, VerdictChip } from "../../kit/display/verdict.tsx";
import { Spinner } from "../../kit/primitives/icons.tsx";
import { nonBreakingHyphen } from "../parts/format.ts";
import { type ProblemResult, resultLabel, resultTooltip } from "../parts/problem-results.ts";

export type ProblemItemProps = {
  readonly problem: ProblemSummary;
  readonly isCurrent: boolean;
  readonly result?: null | ProblemResult;
  readonly onPick: (id: ProblemId) => void;
  readonly dense?: boolean;
};

const problemDisplayTitle = (problem: ProblemSummary): string =>
  problem.title !== undefined && problem.title.length > 0 ? problem.title : problem.shortName;

const RowVerdictBadge = ({
  result,
}: {
  readonly result?: null | ProblemResult;
}): JSX.Element | null => {
  if (result === null) {
    return (
      <span
        aria-busy="true"
        className="inline-block h-5 w-8 rounded-md bg-wash motion-safe:animate-pulse"
      />
    );
  }
  if (result === undefined) {
    return null;
  }
  if (isTransitionalVerdict(result.verdict)) {
    return (
      <span className="flex h-6 min-w-8 items-center justify-center text-muted">
        <Spinner size={14} />
        <span className="sr-only">проверяется</span>
      </span>
    );
  }
  return (
    <VerdictChip
      title={resultTooltip(result)}
      tone={result.verdict.kind === "PT" ? "partial" : result.verdict.kind}
      verdict={result.verdict}
    >
      {resultLabel(result)}
    </VerdictChip>
  );
};

export const ProblemRow = ({
  dense = true,
  isCurrent,
  result,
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
      <FadingText className="min-w-0 flex-1 text-ink" lines={2} title={titleText}>
        {nonBreakingHyphen(titleText)}
      </FadingText>
      <RowVerdictBadge {...(result !== undefined && { result })} />
    </button>
  );
};

const RailGlyph = ({
  result,
  shortName,
}: {
  readonly shortName: string;
  readonly result?: null | ProblemResult;
}): JSX.Element => {
  if (result === null) {
    return (
      <span
        aria-busy="true"
        className="inline-flex size-7 items-center justify-center rounded-md bg-wash text-caption motion-safe:animate-pulse"
      >
        {shortName}
      </span>
    );
  }
  if (result === undefined) {
    return (
      <span className="pno inline-flex size-7 flex-none items-center justify-center rounded-[5px] border border-rule2 text-caption font-semibold text-ink">
        {shortName}
      </span>
    );
  }
  if (isTransitionalVerdict(result.verdict)) {
    return <Spinner size={14} />;
  }
  return (
    <VerdictChip
      className="size-7 min-w-0 px-0 font-semibold"
      tone={result.verdict.kind === "PT" ? "partial" : result.verdict.kind}
      verdict={result.verdict}
    >
      {shortName}
    </VerdictChip>
  );
};

const railStateText = (result: null | ProblemResult | undefined): string => {
  if (result === null) {
    return "Загрузка";
  }
  if (result === undefined) {
    return "не отправлена";
  }
  return isTransitionalVerdict(result.verdict) ? "проверяется" : resultTooltip(result);
};

export type RailItemProps = {
  readonly problem: ProblemSummary;
  readonly isCurrent: boolean;
  readonly result?: null | ProblemResult;
  readonly onPick: (id: ProblemId) => void;
  readonly horizontal?: boolean;
};

export const RailItem = ({
  horizontal = false,
  isCurrent,
  result,
  onPick,
  problem,
}: RailItemProps): JSX.Element => {
  const titleText = problemDisplayTitle(problem);
  return (
    <button
      aria-current={isCurrent ? "true" : undefined}
      aria-label={`${problem.shortName}. ${titleText}: ${railStateText(result)}`}
      className={`bj-press flex flex-none items-center justify-center border-0 ${horizontal ? "size-11 rounded-md" : "h-12 w-full border-b border-rule"} ${isCurrent ? "bg-wash" : "bg-transparent not-disabled:hover:bg-wash"}`}
      onClick={() => {
        onPick(problem.id);
      }}
      title={`${problem.shortName}. ${titleText}`}
      type="button"
    >
      <RailGlyph shortName={problem.shortName} {...(result !== undefined && { result })} />
    </button>
  );
};
