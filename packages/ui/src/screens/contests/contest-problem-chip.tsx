import { type JSX, useLayoutEffect, useRef } from "react";

import type { ContestRef, ContestStatus, ProblemSummary, RunSummary } from "@better-judge/contract";

import type { ContestPhase } from "./contest-timing.tsx";

import { useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { preloadMonaco } from "../../editor/monaco-loader.ts";
import {
  isTransitionalVerdict,
  VerdictChip,
  type VerdictChipProps,
  verdictInfo,
} from "../../kit/display/verdict.tsx";
import { ContestProgressSkeleton } from "../../kit/feedback/skeletons.tsx";
import { Spinner } from "../../kit/primitives/icons.tsx";
import { contestHref } from "../../router/paths.ts";
import { countAccepted, summarizeProgress } from "../parts/contest-progress.ts";

const ProblemNumber = ({ value }: { readonly value: string }): JSX.Element => {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const label = ref.current;
    if (label === null) {
      return;
    }
    const text = document.createRange();
    text.selectNodeContents(label);
    const update = () => {
      const isOverflowing =
        typeof text.getBoundingClientRect === "function"
          ? text.getBoundingClientRect().width > label.getBoundingClientRect().width
          : label.scrollWidth > label.clientWidth;
      label.toggleAttribute("data-overflow", isOverflowing);
    };
    update();

    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null;
    observer?.observe(label);
    const fonts = "fonts" in document ? document.fonts : null;
    fonts?.addEventListener("loadingdone", update);
    return () => {
      observer?.disconnect();
      fonts?.removeEventListener("loadingdone", update);
    };
  }, [value]);

  return (
    <span
      className="block max-w-7 overflow-hidden font-normal whitespace-nowrap text-faint [-webkit-text-stroke:0] data-overflow:invisible lg:max-w-8"
      ref={ref}
    >
      {value}
    </span>
  );
};

const chipForRun = (
  run: RunSummary | undefined,
  unsubmittedName: string | undefined,
): VerdictChipProps => {
  if (run === undefined) {
    return {
      tone: "empty",
      children:
        unsubmittedName === undefined ? undefined : <ProblemNumber value={unsubmittedName} />,
    };
  }
  if (isTransitionalVerdict(run.verdict)) {
    return { tone: "empty", children: <Spinner size={12} /> };
  }
  if (run.verdict.kind === "PT") {
    return { tone: "partial", children: "PT" };
  }
  return { verdict: run.verdict };
};

/** Task chip from the prototype catalog, showing the latest submission independently of the credited score. */
const ProblemChip = ({
  contestRef,
  isResultKnown,
  problem,
  run,
}: {
  readonly contestRef: ContestRef;
  readonly isResultKnown: boolean;
  readonly problem: ProblemSummary;
  readonly run: RunSummary | undefined;
}): JSX.Element => {
  const router = useRouterAdapter();
  const Link = router.Link;
  const title =
    problem.title === undefined ? problem.shortName : `${problem.shortName}. ${problem.title}`;
  const noRunLabel = isResultKnown ? "Нет посылок" : "Результат недоступен";
  const state = run === undefined ? noRunLabel : verdictInfo(run.verdict).ru;
  return (
    <Link
      aria-label={`Задача ${title}: ${state}`}
      className="bj-press flex rounded-[5px] hover:opacity-80"
      onFocus={preloadMonaco}
      onMouseEnter={preloadMonaco}
      title={`${title}: ${state}`}
      to={contestHref.problem(router.basePath, contestRef.contestId, problem.id)}
    >
      <VerdictChip
        className={`min-w-7! px-0! lg:min-w-8! ${isResultKnown && run === undefined ? "bg-transparent inset-ring inset-ring-rule2" : ""}`}
        {...chipForRun(run, isResultKnown ? problem.shortName : undefined)}
      />
    </Link>
  );
};

const ProgressCount = ({
  problems,
  runs,
  phase,
}: {
  readonly problems: readonly ProblemSummary[] | undefined;
  readonly runs: readonly RunSummary[] | undefined;
  readonly phase: ContestPhase;
}): JSX.Element => {
  const accepted = countAccepted(runs ?? [], problems ?? []);
  const tone = phase === "closed" ? "text-muted" : "text-ink";
  const isEmpty = accepted === 0 && (runs?.length ?? 0) === 0;
  return (
    <span
      className={`px-3 text-right whitespace-nowrap md:col-start-4 md:row-start-1 ${isEmpty ? "text-faint" : tone}`}
    >
      {problems === undefined || runs === undefined ? "—" : `${accepted} / ${problems.length}`}
    </span>
  );
};
export const ContestProgress = ({
  isLoading,
  phase,
  contestRef,
  status,
  runs,
}: {
  readonly phase: ContestPhase;
  readonly isLoading: boolean;
  readonly contestRef: ContestRef;
  readonly status: ContestStatus | undefined;
  readonly runs: readonly RunSummary[] | undefined;
}): JSX.Element => {
  if (isLoading) {
    return <ContestProgressSkeleton />;
  }
  const problems = status?.problems;
  const { latest } = summarizeProgress(runs ?? []);
  return (
    <>
      <ProgressCount phase={phase} problems={problems} runs={runs} />
      <span className="relative z-1 col-span-2 col-start-2 row-start-2 mt-2 flex flex-wrap gap-x-0.5 gap-y-[3px] justify-self-start px-3 sm:gap-x-[3px] md:col-span-1 md:col-start-3 md:row-start-1 md:mt-0">
        {problems?.map((problem) => (
          <ProblemChip
            contestRef={contestRef}
            isResultKnown={runs !== undefined}
            key={problem.id}
            problem={problem}
            run={latest.get(problem.id)}
          />
        ))}
      </span>
    </>
  );
};
