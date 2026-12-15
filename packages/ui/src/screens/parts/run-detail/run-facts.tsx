import type { JSX, ReactNode } from "react";

import type { Language, ProblemSummary, RunSummary } from "@better-judge/contract";

import { useRouterAdapter } from "../../../app/contest-app-provider.tsx";
import { FadingText } from "../../../kit/display/fading-text.tsx";
import { isTransitionalVerdict } from "../../../kit/display/verdict.tsx";
import { External } from "../../../kit/primitives/icons.tsx";
import { contestHref } from "../../../router/paths.ts";
import {
  displayLanguageName,
  formatFullDate,
  formatProblemLabel,
  formatRunMemory,
  formatRunTime,
  formatShortDate,
} from "../format.ts";

export type RunFactsProps = {
  readonly contestId: string;
  readonly run: RunSummary;
  readonly problem?: ProblemSummary;
  readonly language?: Language;
  readonly size: "page" | "panel";
};

const Fact = ({
  children,
  label,
  title,
}: {
  readonly label: string;
  readonly children: ReactNode;
  readonly title?: string;
}): JSX.Element => (
  <div className="flex min-w-0 flex-col gap-0.5">
    <dt className="text-caption text-faint">{label}</dt>
    <dd className="m-0 text-subhead text-ink">
      {typeof children === "string" || typeof children === "number" ? (
        <FadingText className="min-w-0" title={title ?? String(children)}>
          {children}
        </FadingText>
      ) : (
        children
      )}
    </dd>
  </div>
);

const DoneMetrics = ({ run }: { readonly run: RunSummary }): JSX.Element | null => {
  if (isTransitionalVerdict(run.verdict)) {
    return null;
  }
  const timeDisplay = formatRunTime(run);
  const memoryDisplay = formatRunMemory(run);
  return (
    <>
      {timeDisplay !== null && <Fact label="Время">{timeDisplay}</Fact>}
      {memoryDisplay !== null && <Fact label="Память">{memoryDisplay}</Fact>}
      {run.showScores !== false && run.score !== undefined && (
        <Fact label="Баллы">{run.score}</Fact>
      )}
      {run.passedTests !== undefined && <Fact label="Пройдено тестов">{run.passedTests}</Fact>}
    </>
  );
};

/** Labelled metadata grid for a run: horizontal strip on a full page, compact wash box in a panel. */
export const RunFacts = ({
  contestId,
  language,
  problem,
  run,
  size,
}: RunFactsProps): JSX.Element => {
  const router = useRouterAdapter();
  const Link = router.Link;
  const problemLabel = formatProblemLabel(problem, run.problemId);
  const listClass =
    size === "page"
      ? "m-0 flex flex-wrap gap-x-10 gap-y-4 border-t border-rule pt-4"
      : "m-0 flex flex-wrap gap-x-6 gap-y-3 rounded-md bg-wash2 px-3.5 py-3";

  return (
    <dl className={listClass}>
      {size === "page" && (
        <Fact label="Задача">
          <Link
            className="flex min-w-0 items-center gap-1.5 text-inherit not-disabled:hover:text-ink"
            title={problem?.title ?? problemLabel}
            to={contestHref.problem(router.basePath, contestId, run.problemId)}
          >
            <FadingText className="min-w-0">{problemLabel}</FadingText>
            <External className="flex-none text-muted" size={13} />
          </Link>
        </Fact>
      )}
      <Fact label="Отправлена" title={formatFullDate(run.submittedAt)}>
        {size === "page" ? formatFullDate(run.submittedAt) : formatShortDate(run.submittedAt)}
      </Fact>
      {language !== undefined && <Fact label="Язык">{displayLanguageName(language)}</Fact>}
      <DoneMetrics run={run} />
    </dl>
  );
};
