import type { JSX } from "react";

import type { ProblemId, ProblemSummary } from "@better-judge/contract";

import { type Messages, useMessages } from "../../i18n/messages.ts";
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
  readonly isPlaceholder?: boolean;
  readonly isResultUnavailable?: boolean;
};

const problemDisplayTitle = (problem: ProblemSummary): string =>
  problem.title !== undefined && problem.title.length > 0 ? problem.title : problem.shortName;

const ResultUnavailable = (): JSX.Element => {
  const m = useMessages();
  return (
    <span aria-label={m.noResult} className="shrink-0 text-muted" role="img" title={m.noResult}>
      —
    </span>
  );
};

const ProblemRowPlaceholder = (): JSX.Element => (
  <span aria-hidden="true" className="flex min-w-0 flex-1 items-center gap-3">
    <span className="h-6 w-[26px] shrink-0 rounded-md bg-wash motion-safe:animate-pulse" />
    <span className="h-3.5 max-w-36 min-w-0 flex-1 rounded-md bg-wash motion-safe:animate-pulse" />
    <span className="ml-auto h-5 w-8 shrink-0 rounded-md bg-wash motion-safe:animate-pulse" />
  </span>
);

const RowVerdictBadge = ({
  result,
}: {
  readonly result?: null | ProblemResult;
}): JSX.Element | null => {
  const m = useMessages();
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
        <span className="sr-only">{m.judging}</span>
      </span>
    );
  }
  return (
    <VerdictChip
      title={resultTooltip(result, m)}
      tone={result.verdict.kind === "PT" ? "partial" : result.verdict.kind}
      verdict={result.verdict}
    >
      {resultLabel(result, m)}
    </VerdictChip>
  );
};

const ProblemRowContent = ({
  isResultUnavailable,
  problem,
  result,
  titleText,
}: {
  readonly isResultUnavailable: boolean;
  readonly problem: ProblemSummary;
  readonly result: null | ProblemResult | undefined;
  readonly titleText: string;
}): JSX.Element => (
  <>
    <span className="pno inline-flex h-6 min-w-[26px] flex-none items-center justify-center rounded-[5px] border border-rule2 px-1.5 text-caption font-semibold text-ink">
      <span className="max-w-24 truncate">{problem.shortName}</span>
    </span>
    <FadingText className="min-w-0 flex-1 text-ink" lines={2} title={titleText}>
      {nonBreakingHyphen(titleText)}
    </FadingText>
    {isResultUnavailable ? (
      <ResultUnavailable />
    ) : (
      <RowVerdictBadge {...(result !== undefined && { result })} />
    )}
  </>
);

export const ProblemRow = ({
  dense = true,
  isCurrent,
  isPlaceholder = false,
  isResultUnavailable = false,
  result,
  onPick,
  problem,
}: ProblemItemProps): JSX.Element => {
  const titleText = problemDisplayTitle(problem);
  return (
    <button
      aria-busy={isPlaceholder || undefined}
      aria-current={isCurrent ? "true" : undefined}
      aria-label={
        isPlaceholder ? `${problem.shortName} ${nonBreakingHyphen(titleText)}` : undefined
      }
      className="hov bj-press flex w-full items-center gap-3 border-0 border-b border-rule pr-4 pl-5 text-left text-subhead not-disabled:hover:bg-wash"
      data-bj-control={`problem-${problem.id}`}
      onClick={() => {
        onPick(problem.id);
      }}
      style={{ minHeight: dense ? 48 : 56, background: isCurrent ? "var(--wash)" : "transparent" }}
      type="button"
    >
      {isPlaceholder ? (
        <ProblemRowPlaceholder />
      ) : (
        <ProblemRowContent {...{ isResultUnavailable, problem, result, titleText }} />
      )}
    </button>
  );
};

/** The rail has no room to grow, so the tooltip and the label of the button hold the whole name. */
const RailName = ({ value }: { readonly value: string }): JSX.Element => (
  <span className="max-w-full truncate">{value}</span>
);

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
        <RailName value={shortName} />
      </span>
    );
  }
  if (result === undefined) {
    return (
      <span className="pno inline-flex size-7 flex-none items-center justify-center rounded-[5px] border border-rule2 text-caption font-semibold text-ink">
        <RailName value={shortName} />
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
      <RailName value={shortName} />
    </VerdictChip>
  );
};

const railStateText = (
  m: Messages,
  { isPlaceholder, isResultUnavailable, result }: RailItemProps,
): string => {
  if (isResultUnavailable === true && isPlaceholder !== true) {
    return m.noResult;
  }
  if (isPlaceholder === true || result === null) {
    return m.loading;
  }
  if (result === undefined) {
    return m.notSubmitted;
  }
  return isTransitionalVerdict(result.verdict) ? m.judging : resultTooltip(result, m);
};

export type RailItemProps = {
  readonly problem: ProblemSummary;
  readonly isCurrent: boolean;
  readonly result?: null | ProblemResult;
  readonly onPick: (id: ProblemId) => void;
  readonly horizontal?: boolean;
  readonly isPlaceholder?: boolean;
  readonly isResultUnavailable?: boolean;
};

const RailItemGlyph = ({
  isPlaceholder,
  isResultUnavailable,
  result,
  shortName,
}: {
  readonly isPlaceholder: boolean;
  readonly isResultUnavailable: boolean;
  readonly result: null | ProblemResult | undefined;
  readonly shortName: string;
}): JSX.Element => {
  if (isPlaceholder) {
    return (
      <span aria-hidden="true" className="size-7 rounded-md bg-wash motion-safe:animate-pulse" />
    );
  }
  if (isResultUnavailable) {
    return (
      <VerdictChip className="size-7 min-w-0 px-0 font-semibold" tone="empty">
        <RailName value={shortName} />
      </VerdictChip>
    );
  }
  return <RailGlyph shortName={shortName} {...(result !== undefined && { result })} />;
};

export const RailItem = (props: RailItemProps): JSX.Element => {
  const m = useMessages();
  const {
    horizontal = false,
    isCurrent,
    isPlaceholder = false,
    isResultUnavailable = false,
    result,
    onPick,
    problem,
  } = props;
  const titleText = problemDisplayTitle(problem);
  const state = railStateText(m, props);
  return (
    <button
      aria-busy={isPlaceholder || undefined}
      aria-current={isCurrent ? "true" : undefined}
      aria-label={`${problem.shortName}. ${titleText}: ${state}`}
      className={`bj-press flex flex-none items-center justify-center border-0 ${horizontal ? "size-11 rounded-md" : "h-12 w-full border-b border-rule"} ${isCurrent ? "bg-wash" : "bg-transparent not-disabled:hover:bg-wash"}`}
      data-bj-control={`problem-${problem.id}`}
      onClick={() => {
        onPick(problem.id);
      }}
      title={`${problem.shortName}. ${titleText}`}
      type="button"
    >
      <RailItemGlyph
        {...{ isPlaceholder, isResultUnavailable, result }}
        shortName={problem.shortName}
      />
    </button>
  );
};
