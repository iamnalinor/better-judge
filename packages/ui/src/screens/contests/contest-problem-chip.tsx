import type { JSX } from "react";

import type { ContestRef, ProblemSummary } from "@better-judge/contract";

import type { ProblemResult } from "../parts/problem-results.ts";

import { useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { preloadMonaco } from "../../editor/monaco-loader.ts";
import {
  isTransitionalVerdict,
  VerdictChip,
  type VerdictChipProps,
  verdictInfo,
} from "../../kit/display/verdict.tsx";
import { Spinner } from "../../kit/primitives/icons.tsx";
import { contestHref } from "../../router/paths.ts";

const chipForRun = (run: ProblemResult | undefined): VerdictChipProps => {
  if (run === undefined) {
    return { tone: "empty" };
  }
  if (isTransitionalVerdict(run.verdict)) {
    return { tone: "empty", children: <Spinner size={12} /> };
  }
  return run.verdict.kind === "PT"
    ? { tone: "partial", verdict: run.verdict, children: run.points ?? run.score }
    : { verdict: run.verdict };
};

/** Task chip from the prototype catalog, driven by the live judge's credited result. */
export const ProblemChip = ({
  contestRef,
  isResultKnown,
  problem,
  run,
}: {
  readonly contestRef: ContestRef;
  readonly isResultKnown: boolean;
  readonly problem: ProblemSummary;
  readonly run: ProblemResult | undefined;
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
      <VerdictChip className="min-w-7! px-0! lg:min-w-8!" {...chipForRun(run)} />
    </Link>
  );
};
