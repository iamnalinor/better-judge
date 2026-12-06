import { type JSX, useEffect } from "react";

import type { ContestRef, ProblemId, ProblemSummary, RunSummary } from "@better-judge/contract";

import { useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { Empty } from "../../kit/feedback/empty.tsx";
import { RunsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { contestHref } from "../../router/paths.ts";
import { NotFoundView } from "../not-found/not-found-view.tsx";
import { PageQueryError } from "../parts/page-query-error.tsx";
import { buildQueryHref, readSearchParams } from "../parts/route-params.ts";
import { useHasSession } from "../parts/session-guard.tsx";
import { useContestStatusQuery, useRunQuery, useRunsQuery } from "../parts/session-queries.ts";
import { useContestRoute } from "../parts/use-contest-route.ts";
import { isPollableVerdict } from "../parts/verdict-format.ts";
import { PaginationBar, RUN_TABLE_COLS, RunRow, RUNS_PER_PAGE } from "./runs-table.tsx";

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

const RunsContent = ({
  contestId,
  onSelectPage,
  orderedRuns,
  problems,
  requestedPage,
}: {
  readonly contestId: string;
  readonly orderedRuns: readonly RunSummary[];
  readonly problems: readonly ProblemSummary[];
  readonly requestedPage: number;
  readonly onSelectPage: (nextPage: number) => void;
}): JSX.Element => {
  const router = useRouterAdapter();
  const Link = router.Link;

  if (orderedRuns.length === 0) {
    const firstProblem = problems[0];
    const emptyAction =
      firstProblem === undefined ? undefined : (
        <Link
          className="bj-press inline-flex h-10 items-center gap-2 rounded-md bg-ink px-4 text-subhead font-semibold text-paper not-disabled:hover:bg-ink-hover"
          to={contestHref.problem(router.basePath, contestId, firstProblem.id)}
        >
          К задачам
        </Link>
      );
    return <Empty action={emptyAction} title="Посылок пока нет" />;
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
        className={`${RUN_TABLE_COLS} hidden border-b border-rule2 text-footnote font-semibold text-muted md:grid`}
      >
        <span className="px-3 py-2.5">№</span>
        <span className="px-3 py-2.5">Отправлена</span>
        <span className="px-3 py-2.5">Задача</span>
        <span className="px-3 py-2.5">Вердикт</span>
        <span className="px-3 py-2.5 text-right">Время</span>
        <span className="px-3 py-2.5 text-right">Память</span>
      </div>
      <div className="bj-fade-in" key={currentPage}>
        {visibleRuns.map((run) => {
          const problem = problemMap.get(run.problemId);
          return (
            <RunRow
              contestId={contestId}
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

const RunsScreenBody = ({
  contestId,
  contestRef,
}: {
  readonly contestId: string;
  readonly contestRef: ContestRef;
}): JSX.Element => {
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const location = router.useLocation();

  const statusQuery = useContestStatusQuery(contestRef);
  const runsQuery = useRunsQuery(contestRef);
  const orderedRuns = (runsQuery.data ?? []).toSorted((a, b) => b.submittedAt - a.submittedAt);
  const activeRun = orderedRuns.find((item) => isPollableVerdict(item.verdict));

  useRunQuery(contestRef, activeRun?.id, {
    ...(activeRun !== undefined && { initialVerdict: activeRun.verdict }),
    poll: activeRun !== undefined,
  });

  if (runsQuery.isPending) {
    return <RunsSkeleton />;
  }
  if (runsQuery.isError) {
    return (
      <PageQueryError
        error={runsQuery.error}
        onRetry={() => {
          void runsQuery.refetch();
        }}
      />
    );
  }

  return (
    <main className={`${LAYOUT_PAGE} pt-10 pb-24 sm:pt-14`}>
      <h1 className="m-0 mb-6 text-headline font-bold tracking-[-0.01em] text-ink">Мои посылки</h1>
      <RunsContent
        contestId={contestId}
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
export const RunsView = ({ contestId: contestIdProp }: RunsViewProps): JSX.Element | null => {
  const { contestId, contestRef } = useContestRoute(contestIdProp);
  const hasSession = useHasSession(contestRef);

  useEffect(() => {
    document.title =
      contestId === undefined ? "Страница не найдена · Better Judge" : "Мои посылки · Better Judge";
  }, [contestId]);

  if (contestId === undefined || contestRef === undefined) {
    return <NotFoundView title="Контест не найден" />;
  }
  return hasSession ? <RunsScreenBody contestId={contestId} contestRef={contestRef} /> : null;
};
