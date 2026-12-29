import { type JSX, useState } from "react";

import type { ProblemSummary, RunSummary } from "@better-judge/contract";

import { useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { useMessages } from "../../i18n/messages.ts";
import { FadingText } from "../../kit/display/fading-text.tsx";
import { isTransitionalVerdict, verdictInfo, VerdictText } from "../../kit/display/verdict.tsx";
import { ChevronLeft, ChevronRight, Spinner } from "../../kit/primitives/icons.tsx";
import { contestHref } from "../../router/paths.ts";
import {
  formatFullDate,
  formatProblemLabel,
  formatRunMemory,
  formatRunTime,
  formatShortDate,
} from "../parts/format.ts";
import { verdictDetailText, verdictShortLabel, verdictTooltip } from "../parts/verdict-format.ts";

export const RUNS_PER_PAGE = 20;
// The first track fits a 10-digit submission ID plus its horizontal padding.
export const RUN_TABLE_COLS =
  "grid grid-cols-[5.75rem_minmax(0,1fr)_fit-content(45%)] md:grid-cols-[7rem_148px_minmax(0,1fr)_minmax(132px,1fr)_72px_84px] lg:grid-cols-[7rem_176px_minmax(0,1fr)_248px_72px_84px]";

const isPageVisible = (index: number, pageCount: number, current: number): boolean =>
  pageCount <= 7 ||
  index === 0 ||
  index === pageCount - 1 ||
  Math.abs(index - current) <= 1 ||
  (current < 3 && index < 4) ||
  (current > pageCount - 4 && index > pageCount - 5);

// A phone has less width for this bar than seven numbered buttons need. There it shows the current page
// with both neighbours and, when they are further away, the first and the last page.
const isPageCompact = (index: number, pageCount: number, current: number): boolean =>
  pageCount <= 5 || index === 0 || index === pageCount - 1 || Math.abs(index - current) <= 1;

/** Widths an ellipsis is shown at: both, or one of them. */
type GapScope = "all" | "phone" | "wide";
type PaginationEntry =
  | { readonly gap: GapScope }
  | { readonly index: number; readonly isOnPhone: boolean };

const hasGapAfter = (pages: readonly number[], index: number): boolean => {
  const position = pages.indexOf(index);
  return position !== -1 && position < pages.length - 1 && (pages[position + 1] ?? 0) - index > 1;
};

const gapScope = (hasWideGap: boolean, hasPhoneGap: boolean): GapScope => {
  if (hasWideGap && hasPhoneGap) {
    return "all";
  }
  return hasWideGap ? "wide" : "phone";
};

const buildPagination = (pageCount: number, current: number): readonly PaginationEntry[] => {
  const wide: number[] = [];
  const phone: number[] = [];
  for (let i = 0; i < pageCount; i += 1) {
    if (isPageVisible(i, pageCount, current)) {
      wide.push(i);
    }
    if (isPageCompact(i, pageCount, current)) {
      phone.push(i);
    }
  }
  // The wide list has every page the phone shows, so each entry is placed after its page from that list.
  return wide.flatMap((index) => {
    const entries: PaginationEntry[] = [{ index, isOnPhone: phone.includes(index) }];
    const hasWideGap = hasGapAfter(wide, index);
    const hasPhoneGap = hasGapAfter(phone, index);
    if (hasWideGap || hasPhoneGap) {
      entries.push({ gap: gapScope(hasWideGap, hasPhoneGap) });
    }
    return entries;
  });
};

const GAP_SCOPE_CLASS: Readonly<Record<GapScope, string>> = {
  all: "",
  phone: "sm:hidden",
  wide: "max-sm:hidden",
};

const JudgingRun = ({
  run,
  label,
}: {
  readonly run: RunSummary;
  readonly label: string;
}): JSX.Element => (
  <span className="flex min-w-0 items-center gap-2 text-subhead text-muted">
    <Spinner size={13} />
    <FadingText className="min-w-0">{label}</FadingText>
    {run.verdict.kind === "RUN" && run.passedTests !== undefined && (
      <span className="flex-none tabular-nums">· {run.passedTests + 1}</span>
    )}
  </span>
);

const RunProblemName = ({
  problem,
  problemId,
}: {
  readonly problem: ProblemSummary | undefined;
  readonly problemId: string;
}): JSX.Element => {
  const problemText = formatProblemLabel(problem, problemId);
  return (
    <span
      className="col-start-2 row-start-1 min-w-0 px-1 text-ink md:col-start-3 md:px-3 md:py-3.5"
      title={problem?.title ?? problemText}
    >
      <FadingText className="min-w-0">{problemText}</FadingText>
    </span>
  );
};

export const RunRow = ({
  contestId,
  isNew = false,
  problem,
  run,
}: {
  readonly contestId: string;
  readonly isNew?: boolean;
  readonly run: RunSummary;
  readonly problem?: ProblemSummary;
}): JSX.Element => {
  const m = useMessages();
  const router = useRouterAdapter();
  const [isFlashing] = useState(isNew);
  const Link = router.Link;
  const isTransitional = isTransitionalVerdict(run.verdict);
  const meta = verdictInfo(run.verdict, m);
  const detail = verdictDetailText(run, m);
  const time = formatRunTime(run, m) ?? "—";
  const memory = formatRunMemory(run, m) ?? "—";

  return (
    <Link
      className={`row bj-row ${RUN_TABLE_COLS} items-center border-b border-rule py-2.5 text-subhead md:py-0 md:text-body ${isFlashing ? "bj-flash" : ""}`}
      to={contestHref.run(router.basePath, contestId, run.id)}
    >
      <span className="row-span-2 min-w-0 self-start px-1 text-muted tabular-nums md:row-span-1 md:self-center md:px-2 md:py-3.5">
        <FadingText className="min-w-0" title={run.id}>
          {run.id}
        </FadingText>
      </span>
      <span
        className="col-start-2 row-start-2 px-1 text-footnote whitespace-nowrap text-muted md:col-start-2 md:row-start-1 md:px-3 md:py-3.5 md:text-body"
        title={formatFullDate(run.submittedAt, m)}
      >
        <FadingText className="min-w-0">{formatShortDate(run.submittedAt, m)}</FadingText>
      </span>
      <RunProblemName problem={problem} problemId={run.problemId} />
      <span className="col-start-3 row-span-2 row-start-1 flex min-w-0 items-center justify-end px-1 md:col-start-4 md:row-span-1 md:justify-start md:px-3">
        {isTransitional ? (
          <JudgingRun label={meta.label} run={run} />
        ) : (
          <span className="min-w-0 text-subhead" title={verdictTooltip(run, m)}>
            <FadingText className="hidden whitespace-pre md:block">
              <VerdictText variant="plain" verdict={run.verdict}>
                {meta.label}
              </VerdictText>
              {detail !== null && <span className="verdict-detail text-ink"> · {detail}</span>}
            </FadingText>
            <FadingText className="md:hidden">
              <VerdictText variant="plain" verdict={run.verdict}>
                {verdictShortLabel(run, m)}
              </VerdictText>
            </FadingText>
          </span>
        )}
      </span>
      <span className="hidden px-3 py-3.5 text-right whitespace-nowrap text-muted tabular-nums md:block">
        <FadingText className="min-w-0" title={time}>
          {time}
        </FadingText>
      </span>
      <span className="hidden px-3 py-3.5 text-right whitespace-nowrap text-muted tabular-nums md:block">
        <FadingText className="min-w-0" title={memory}>
          {memory}
        </FadingText>
      </span>
    </Link>
  );
};

// On a phone every control is 32 px wide and 44 px tall. The arrows' larger hit area would overlap the
// neighbouring page button there, so it matches the button.
const ARROW_CLASS =
  "bj-press hit-44 relative flex size-10 items-center justify-center rounded-md border-0 bg-transparent text-muted not-disabled:hover:bg-wash disabled:opacity-35";
const ARROW_PHONE_CLASS = "max-sm:h-11 max-sm:w-8 max-sm:after:w-full max-sm:after:min-w-0";
const PAGE_CLASS =
  "bj-press h-10 min-w-10 rounded-md border-0 px-1.5 text-subhead max-sm:h-11 max-sm:min-w-8 max-sm:px-0";

export const PaginationBar = ({
  onSelectPage,
  page,
  pageCount,
  total,
}: {
  readonly page: number;
  readonly pageCount: number;
  readonly total: number;
  readonly onSelectPage: (nextPage: number) => void;
}): JSX.Element => {
  const m = useMessages();
  const pages = buildPagination(pageCount, page);
  return (
    <nav aria-label={m.pages} className="mt-5 flex items-center gap-1 max-sm:gap-0.5">
      <button
        aria-label={m.previousPage}
        className={`${ARROW_CLASS} ${ARROW_PHONE_CLASS}`}
        disabled={page === 0}
        onClick={() => {
          onSelectPage(page - 1);
        }}
        type="button"
      >
        <ChevronLeft />
      </button>
      {pages.map((entry) =>
        "gap" in entry ? (
          <span
            aria-hidden="true"
            className={`min-w-7 text-center text-faint max-sm:min-w-4 ${GAP_SCOPE_CLASS[entry.gap]}`}
            key={`gap-${entry.gap}-${pages.indexOf(entry)}`}
          >
            …
          </span>
        ) : (
          <button
            aria-current={entry.index === page ? "page" : undefined}
            className={`${PAGE_CLASS} ${entry.isOnPhone ? "" : "max-sm:hidden"} ${entry.index === page ? "bg-wash font-semibold text-ink" : "bg-transparent text-muted not-disabled:hover:bg-wash"}`}
            key={entry.index}
            onClick={() => {
              onSelectPage(entry.index);
            }}
            type="button"
          >
            {entry.index + 1}
          </button>
        ),
      )}
      <button
        aria-label={m.nextPage}
        className={`${ARROW_CLASS} ${ARROW_PHONE_CLASS}`}
        disabled={page >= pageCount - 1}
        onClick={() => {
          onSelectPage(page + 1);
        }}
        type="button"
      >
        <ChevronRight />
      </button>
      <span className="ml-3 hidden text-footnote whitespace-nowrap text-muted sm:inline">
        {page * RUNS_PER_PAGE + 1}–{Math.min(total, (page + 1) * RUNS_PER_PAGE)} {m.of} {total}
      </span>
    </nav>
  );
};
