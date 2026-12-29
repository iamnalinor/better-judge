import type { JSX } from "react";

import type { ContestRef, ProblemId, ProblemSummary, RunSummary } from "@better-judge/contract";

import {
  useDocumentTitle,
  useRouterAdapter,
  useSessionUser,
} from "../../app/contest-app-provider.tsx";
import { useMessages } from "../../i18n/messages.ts";
import { Empty } from "../../kit/feedback/empty.tsx";
import { RunsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { contestHref } from "../../router/paths.ts";
import { NotFoundView } from "../not-found/not-found-view.tsx";
import { findActiveRun } from "../parts/active-run.ts";
import { PageQueryError } from "../parts/page-query-error.tsx";
import { buildQueryHref, readSearchParams } from "../parts/route-params.ts";
import { ContestSessionGate } from "../parts/session-guard.tsx";
import { useContestStatusQuery, useRunQuery, useRunsQuery } from "../parts/session-queries.ts";
import { useContestRoute } from "../parts/use-contest-route.ts";
import { useRetainedFailure } from "../parts/use-retained-failure.ts";
import { PaginationBar, RUN_TABLE_COLS, RunRow, RUNS_PER_PAGE } from "./runs-table.tsx";
import { useSeenThrough } from "./use-seen-through.ts";

export type RunsViewProps = {
  readonly contestId?: string;
};

const parsePageIndex = (search: string): number => {
  const pageParam = readSearchParams(search).get("page") ?? "";
  const pageNum = Number(pageParam);
  return /^\d+$/.test(pageParam) && Number.isSafeInteger(pageNum) && pageNum >= 1 ? pageNum - 1 : 0;
};

const indexProblems = (
  problems: readonly ProblemSummary[],
): ReadonlyMap<ProblemId, ProblemSummary> => {
  const map = new Map<ProblemId, ProblemSummary>();
  for (const problem of problems) {
    map.set(problem.id, problem);
  }
  return map;
};

const EmptyRuns = ({
  basePath,
  contestId,
}: {
  readonly basePath: string;
  readonly contestId: string;
}): JSX.Element => {
  const m = useMessages();
  const router = useRouterAdapter();
  const Link = router.Link;
  return (
    <div className="flex min-h-[calc(100dvh-var(--top-bar,61px)-260px)] items-center justify-center">
      <Empty
        action={
          <Link
            className="bj-press flex h-10 items-center gap-2 rounded-md bg-ink px-4 text-subhead font-semibold text-paper not-disabled:hover:bg-ink-hover"
            to={contestHref.problem(basePath, contestId)}
          >
            {m.backProblems}
          </Link>
        }
        title={m.noSubmissionsYet}
      />
    </div>
  );
};

const RunsContent = ({
  contestRef,
  contestId,
  onSelectPage,
  orderedRuns,
  problems,
  requestedPage,
}: {
  readonly contestRef: ContestRef;
  readonly contestId: string;
  readonly orderedRuns: readonly RunSummary[];
  readonly problems: readonly ProblemSummary[];
  readonly requestedPage: number;
  readonly onSelectPage: (nextPage: number) => void;
}): JSX.Element => {
  const m = useMessages();
  const router = useRouterAdapter();
  const userId = useSessionUser(contestRef)?.id;
  const seen = useSeenThrough(contestRef, orderedRuns, {
    requestedPage,
    ...(userId !== undefined && { userId }),
  });

  if (orderedRuns.length === 0) {
    return <EmptyRuns basePath={router.basePath} contestId={contestId} />;
  }

  const pageCount = Math.max(1, Math.ceil(orderedRuns.length / RUNS_PER_PAGE));
  const currentPage = Math.min(requestedPage, pageCount - 1);
  const visibleRuns = orderedRuns.slice(
    currentPage * RUNS_PER_PAGE,
    (currentPage + 1) * RUNS_PER_PAGE,
  );
  const problemMap = indexProblems(problems);

  return (
    <>
      <div
        className={`${RUN_TABLE_COLS} hidden border-b border-[color-mix(in_srgb,var(--ink)_40%,transparent)] text-footnote font-semibold text-muted md:grid`}
      >
        <span className="px-3 py-2.5">{m.numberSign}</span>
        <span className="px-3 py-2.5">{m.sentAt}</span>
        <span className="px-3 py-2.5">{m.problem}</span>
        <span className="px-3 py-2.5">{m.verdict}</span>
        <span className="px-3 py-2.5 text-right">{m.time}</span>
        <span className="px-3 py-2.5 text-right">{m.memory}</span>
      </div>
      <div className="fade-in bj-fade-in" key={currentPage}>
        {visibleRuns.map((run) => {
          const problem = problemMap.get(run.problemId);
          return (
            <RunRow
              contestId={contestId}
              isNew={run.submittedAt > seen}
              key={run.id}
              run={run}
              {...(problem !== undefined && { problem })}
            />
          );
        })}
      </div>
      {pageCount > 1 && (
        <PaginationBar
          onSelectPage={onSelectPage}
          page={currentPage}
          pageCount={pageCount}
          total={orderedRuns.length}
        />
      )}
    </>
  );
};

const compareRunsDesc = (a: RunSummary, b: RunSummary): number => {
  const timeDiff = b.submittedAt - a.submittedAt;
  return timeDiff === 0 ? b.id.localeCompare(a.id, undefined, { numeric: true }) : timeDiff;
};

const RunsScreenBody = ({
  contestId,
  contestRef,
}: {
  readonly contestId: string;
  readonly contestRef: ContestRef;
}): JSX.Element => {
  const m = useMessages();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const location = router.useLocation();

  const statusQuery = useContestStatusQuery(contestRef);
  const runsQuery = useRunsQuery(contestRef);
  const failure = useRetainedFailure(runsQuery);
  const orderedRuns = (runsQuery.data ?? []).toSorted(compareRunsDesc);

  const activeRun = findActiveRun(runsQuery.data);
  useRunQuery(contestRef, activeRun?.id, {
    includeSource: false,
    ...(activeRun !== undefined && { initialVerdict: activeRun.verdict }),
    poll: true,
  });

  if (failure === undefined && runsQuery.isPending) {
    return <RunsSkeleton />;
  }
  if (failure !== undefined) {
    return (
      <PageQueryError
        error={failure.error}
        isRetrying={runsQuery.isFetching}
        onRetry={async () => await runsQuery.refetch()}
      />
    );
  }

  return (
    <main className={`${LAYOUT_PAGE} pt-10 pb-24 sm:pt-14`}>
      <h1 className="m-0 mb-6 text-headline font-bold tracking-[-0.01em] text-ink">
        {m.mySubmissions}
      </h1>
      <RunsContent
        contestId={contestId}
        contestRef={contestRef}
        onSelectPage={(nextPage) => {
          const params =
            nextPage > 0
              ? new URLSearchParams({ page: String(nextPage + 1) })
              : new URLSearchParams();
          void navigate(buildQueryHref(location.pathname, params), { replace: true });
        }}
        orderedRuns={orderedRuns}
        problems={statusQuery.data?.problems ?? []}
        requestedPage={parsePageIndex(location.search)}
      />
    </main>
  );
};

/** Contest submissions list with time/memory columns, pagination, and single active-run polling. */
export const RunsView = ({ contestId: contestIdProp }: RunsViewProps): JSX.Element => {
  const m = useMessages();
  const { contestId, contestRef } = useContestRoute(contestIdProp);

  useDocumentTitle(contestId === undefined ? m.notFound : m.mySubmissions);

  if (contestId === undefined || contestRef === undefined) {
    return <NotFoundView title={m.noContest} />;
  }
  return (
    <ContestSessionGate contestRef={contestRef} fallback={<RunsSkeleton />}>
      <RunsScreenBody contestId={contestId} contestRef={contestRef} />
    </ContestSessionGate>
  );
};
