import type { JSX, ReactNode } from "react";

import type { Language, ProblemSummary, RunSummary } from "@better-judge/contract";

import { useRouterAdapter } from "../../../app/contest-app-provider.tsx";
import { isTransitionalVerdict } from "../../../kit/display/verdict.tsx";
import { External } from "../../../kit/primitives/icons.tsx";
import { contestHref } from "../../../router/paths.ts";
import { formatFullDate, formatMemoryBytes, formatShortDate, formatTimeMs } from "../format.ts";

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
}: {
  readonly label: string;
  readonly children: ReactNode;
}): JSX.Element => (
  <div className="flex min-w-0 flex-col gap-0.5">
    <dt className="text-caption text-faint">{label}</dt>
    <dd className="m-0 truncate text-subhead text-ink">{children}</dd>
  </div>
);

const formatProblemText = (problem: ProblemSummary | undefined, fallbackId: string): string => {
  if (problem === undefined) {
    return fallbackId;
  }
  return problem.title === undefined ? problem.shortName : `${problem.shortName}. ${problem.title}`;
};

const formatRunTime = (run: RunSummary): null | string => {
  if (run.timeMs === undefined) {
    return null;
  }
  const formatted = formatTimeMs(run.timeMs);
  return run.verdict.kind === "TL" || run.verdict.kind === "WT" ? `> ${formatted}` : formatted;
};

const formatRunMemory = (run: RunSummary): null | string => {
  if (run.memoryBytes === undefined) {
    return null;
  }
  const formatted = formatMemoryBytes(run.memoryBytes);
  return run.verdict.kind === "ML" ? `> ${formatted}` : formatted;
};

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
      {run.score !== undefined && <Fact label="Баллы">{run.score}</Fact>}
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
  const problemLabel = formatProblemText(problem, run.problemId);
  const listClass =
    size === "page"
      ? "m-0 flex flex-wrap gap-x-10 gap-y-4 border-t border-rule pt-4"
      : "m-0 flex flex-wrap gap-x-6 gap-y-3 rounded-md bg-wash2 px-3.5 py-3";

  return (
    <dl className={listClass}>
      {size === "page" && (
        <Fact label="Задача">
          <Link
            className="bj-quiet flex min-w-0 items-center gap-1.5"
            title={problem?.title ?? problemLabel}
            to={contestHref.problem(router.basePath, contestId, run.problemId)}
          >
            <span className="truncate">{problemLabel}</span>
            <External className="flex-none text-muted" size={13} />
          </Link>
        </Fact>
      )}
      <Fact label="Отправлена">
        <span title={formatFullDate(run.submittedAt)}>
          {size === "page" ? formatFullDate(run.submittedAt) : formatShortDate(run.submittedAt)}
        </span>
      </Fact>
      {language !== undefined && <Fact label="Язык">{language.name}</Fact>}
      <DoneMetrics run={run} />
    </dl>
  );
};
