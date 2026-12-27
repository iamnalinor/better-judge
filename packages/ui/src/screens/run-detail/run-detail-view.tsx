import type { JSX } from "react";

import {
  runId as brandRunId,
  type ContestRef,
  isProviderError,
  type RunDetails,
  type RunId,
  type RunSummary,
} from "@better-judge/contract";

import { useDocumentTitle, useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { verdictInfo } from "../../kit/display/verdict.tsx";
import { RunPageSkeleton } from "../../kit/feedback/skeletons.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { ChevronLeft } from "../../kit/primitives/icons.tsx";
import { contestHref } from "../../router/paths.ts";
import { NotFoundView } from "../not-found/not-found-view.tsx";
import { PageQueryError } from "../parts/page-query-error.tsx";
import { useRunArrowShortcuts } from "../parts/run-arrow-shortcuts.ts";
import { useHighlightedRunCode } from "../parts/run-detail/compiler-log.tsx";
import { RunCode } from "../parts/run-detail/run-code.tsx";
import { RunEvidence } from "../parts/run-detail/run-evidence.tsx";
import { RunFacts } from "../parts/run-detail/run-facts.tsx";
import { RunSourceError } from "../parts/run-detail/run-source-error.tsx";
import { RunVerdict } from "../parts/run-detail/run-verdict.tsx";
import { ContestSessionGate } from "../parts/session-guard.tsx";
import { useContestStatusQuery, useRunQuery, useRunsQuery } from "../parts/session-queries.ts";
import { useContestRoute } from "../parts/use-contest-route.ts";
import { useRetainedFailure } from "../parts/use-retained-failure.ts";
import { findAdjacentRuns, RunNavigationFooter } from "./run-navigation.tsx";

export type RunDetailViewProps = {
  readonly contestId?: string;
  readonly runId?: string;
};

const RunErrorState = ({
  basePath,
  contestId,
  error,
  isRetrying,
  onRetry,
  rawRunId,
}: {
  readonly basePath: string;
  readonly contestId: string;
  readonly rawRunId: string;
  readonly error: unknown;
  readonly isRetrying: boolean;
  readonly onRetry: () => unknown;
}): JSX.Element => {
  if (isProviderError(error) && error.kind === "notFound") {
    return (
      <NotFoundView
        actionLabel="Все посылки"
        actionTo={contestHref.runs(basePath, contestId)}
        note={`Посылки №${rawRunId} в контесте ${contestId} нет.`}
        title="Посылка не найдена"
      />
    );
  }
  return <PageQueryError error={error} isRetrying={isRetrying} onRetry={onRetry} />;
};

const useRunDocument = (run: RunDetails | undefined) => {
  const runCodeRef = useHighlightedRunCode(run);
  useDocumentTitle(run === undefined ? "Посылка" : `Посылка ${run.id}`);
  return runCodeRef;
};

const RunSourceBlock = ({
  contestRef,
  isRetrying,
  onRetry,
  run,
  runs,
  runCodeRef,
}: {
  readonly contestRef: ContestRef;
  readonly isRetrying: boolean;
  readonly onRetry: () => unknown;
  readonly run: RunDetails;
  readonly runs: readonly RunSummary[];
  readonly runCodeRef: ReturnType<typeof useRunDocument>;
}): JSX.Element | null => {
  const previous =
    run.source === undefined
      ? undefined
      : findAdjacentRuns(
          runs.filter((item) => item.problemId === run.problemId),
          run.id,
        ).prevRun;
  const previousSource = useRunQuery(contestRef, previous?.id, { poll: false }).data?.source;
  if (run.source !== undefined) {
    return (
      <div className="mt-10">
        <RunCode
          code={run.source}
          key={run.id}
          ref={runCodeRef}
          size="page"
          {...(previousSource !== undefined && {
            against: { code: previousSource, label: "предыдущей посылкой", older: true },
          })}
        />
      </div>
    );
  }
  return run.sourceError === undefined ? null : (
    <div className="mt-10">
      <RunSourceError error={run.sourceError} isRetrying={isRetrying} onRetry={onRetry} />
    </div>
  );
};

const RunBreadcrumbs = ({
  contestId,
  runId,
}: {
  readonly contestId: string;
  readonly runId: RunId;
}): JSX.Element => {
  const router = useRouterAdapter();
  const Link = router.Link;
  return (
    <nav
      aria-label="Навигация"
      className="flex min-h-10 items-center gap-1.5 text-footnote text-muted"
    >
      <Link
        className="quiet flex items-center gap-1 text-inherit not-disabled:hover:text-ink"
        to={contestHref.runs(router.basePath, contestId)}
      >
        <ChevronLeft size={14} />
        Мои посылки
      </Link>
      <span aria-hidden="true" className="text-faint">
        /
      </span>
      <span className="text-ink">{runId}</span>
    </nav>
  );
};

const RunDetailContent = ({
  contestId,
  contestRef,
  isRetrying,
  neighbours,
  onNavigate,
  onRetry,
  run,
  runs,
  runCodeRef,
  status,
}: {
  readonly contestId: string;
  readonly contestRef: ContestRef;
  readonly isRetrying: boolean;
  readonly neighbours: {
    readonly nextRun: ReturnType<typeof findAdjacentRuns>["nextRun"];
    readonly prevRun: ReturnType<typeof findAdjacentRuns>["prevRun"];
  };
  readonly onNavigate: (id: RunId) => void;
  readonly onRetry: () => unknown;
  readonly run: RunDetails;
  readonly runs: readonly RunSummary[];
  readonly runCodeRef: ReturnType<typeof useRunDocument>;
  readonly status: ReturnType<typeof useContestStatusQuery>["data"];
}): JSX.Element => {
  const problem = status?.problems.find((item) => item.id === run.problemId);
  const language = status?.languages.find((item) => item.id === run.languageId);

  return (
    <main className={`${LAYOUT_PAGE} pt-4 pb-24 sm:pt-8`}>
      <RunBreadcrumbs contestId={contestId} runId={run.id} />
      <h1 className="m-0 mt-2 mb-6 sm:mt-3">
        <span className="sr-only">Посылка {run.id}: </span>
        <RunVerdict
          key={run.id}
          run={run}
          size="page"
          {...(status?.clockOffsetMs !== undefined && { clockOffsetMs: status.clockOffsetMs })}
        />
      </h1>
      <RunFacts
        contestId={contestId}
        run={run}
        size="page"
        {...(language !== undefined && { language })}
        {...(problem !== undefined && { problem })}
      />
      <div className="mt-10 flex flex-col gap-10 empty:hidden">
        <RunEvidence
          contestRef={contestRef}
          onJumpLine={(line) => {
            runCodeRef.current?.reveal(line);
          }}
          run={run}
          size="page"
        />
      </div>
      <RunSourceBlock
        contestRef={contestRef}
        isRetrying={isRetrying}
        onRetry={onRetry}
        run={run}
        runCodeRef={runCodeRef}
        runs={runs}
      />
      <RunNavigationFooter
        onNavigate={onNavigate}
        {...(neighbours.nextRun !== undefined && { nextRun: neighbours.nextRun })}
        {...(neighbours.prevRun !== undefined && { prevRun: neighbours.prevRun })}
      />
      <p className="sr-only">{verdictInfo(run.verdict).ru}</p>
    </main>
  );
};

const RunDetailBody = ({
  brandedRunId,
  contestId,
  contestRef,
}: {
  readonly contestId: string;
  readonly contestRef: ContestRef;
  readonly brandedRunId: RunId;
}): JSX.Element => {
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const statusQuery = useContestStatusQuery(contestRef);
  const runs = useRunsQuery(contestRef).data ?? [];
  const runQuery = useRunQuery(contestRef, brandedRunId, { poll: true });
  const failure = useRetainedFailure(runQuery, brandedRunId);
  const { nextRun, prevRun } = findAdjacentRuns(runs, brandedRunId);
  const runCodeRef = useRunDocument(runQuery.data);

  const goToRun = (targetId: RunId): void => {
    void navigate(contestHref.run(router.basePath, contestId, targetId));
  };

  useRunArrowShortcuts({
    isActive: runQuery.data !== undefined,
    ...(prevRun !== undefined && {
      onPrev: () => {
        goToRun(prevRun.id);
      },
    }),
    ...(nextRun !== undefined && {
      onNext: () => {
        goToRun(nextRun.id);
      },
    }),
  });

  if (failure !== undefined) {
    return (
      <RunErrorState
        basePath={router.basePath}
        contestId={contestId}
        error={failure.error}
        isRetrying={runQuery.isFetching}
        onRetry={async () => await runQuery.refetch()}
        rawRunId={brandedRunId}
      />
    );
  }
  if (runQuery.data === undefined) {
    return <RunPageSkeleton />;
  }

  return (
    <RunDetailContent
      contestId={contestId}
      contestRef={contestRef}
      isRetrying={runQuery.isFetching}
      neighbours={{ nextRun, prevRun }}
      onNavigate={goToRun}
      onRetry={async () => await runQuery.refetch()}
      run={runQuery.data}
      runCodeRef={runCodeRef}
      runs={runs}
      status={statusQuery.data}
    />
  );
};

/** Full-page submission detail view with active polling, protocol inspection, and keyboard navigation. */
export const RunDetailView = ({
  contestId: contestIdProp,
  runId: runIdProp,
}: RunDetailViewProps): JSX.Element => {
  const { parsedRoute, contestId, contestRef } = useContestRoute(contestIdProp);
  const rawRunId = runIdProp ?? parsedRoute.runId;

  if (contestId === undefined || contestRef === undefined || rawRunId === undefined) {
    return <NotFoundView title="Посылка не найдена" />;
  }
  return (
    <ContestSessionGate contestRef={contestRef} fallback={<RunPageSkeleton />}>
      <RunDetailBody
        brandedRunId={brandRunId(rawRunId)}
        contestId={contestId}
        contestRef={contestRef}
      />
    </ContestSessionGate>
  );
};
