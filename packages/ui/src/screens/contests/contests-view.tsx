import { type JSX, useEffect } from "react";

import type { ContestRef, ContestStatus, ContestSummary, RunSummary } from "@better-judge/contract";

import {
  useAccountUser,
  useContestApp,
  useRouterAdapter,
  useSession,
} from "../../app/contest-app-provider.tsx";
import { useCatalogQuery } from "../../app/use-catalog-query.ts";
import { preloadMonaco } from "../../editor/monaco-loader.ts";
import { Empty } from "../../kit/feedback/empty.tsx";
import { ContestsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { contestHref } from "../../router/paths.ts";
import { summarizeProgress } from "../parts/contest-progress.ts";
import { PageQueryError } from "../parts/page-query-error.tsx";
import { problemResults } from "../parts/problem-results.ts";
import { buildQueryHref, readSearchParams } from "../parts/route-params.ts";
import { useContestStatusQuery, useRunsQuery } from "../parts/session-queries.ts";
import { useNow } from "../parts/use-now.ts";
import { ProblemChip } from "./contest-problem-chip.tsx";
import {
  CONTEST_GROUP_LABELS,
  type ContestGroup,
  contestGroup,
  ContestTime,
} from "./contest-timing.tsx";
import { type ContestPreview, useAccountPreviews } from "./use-account-previews.ts";

export type ContestsViewProps = {
  readonly defaultContestId?: string;
};

const ROW_COLS =
  "grid grid-cols-[48px_minmax(0,1fr)_auto] md:grid-cols-[56px_minmax(0,1fr)_300px_88px_148px] lg:grid-cols-[72px_minmax(0,1fr)_336px_108px_148px]";

const ContestProgress = ({
  contestRef,
  status,
  runs,
}: {
  readonly contestRef: ContestRef;
  readonly status: ContestStatus | undefined;
  readonly runs: readonly RunSummary[] | undefined;
}): JSX.Element => {
  const problems = status?.problems;
  const { solved } = summarizeProgress(runs ?? [], problems);
  const results = status === undefined ? undefined : problemResults(status, runs ?? []);
  return (
    <>
      <span
        className={`px-3 text-right whitespace-nowrap md:col-start-4 md:row-start-1 ${solved.size === 0 ? "text-faint" : "text-muted"}`}
      >
        {problems === undefined || runs === undefined ? "—" : `${solved.size} / ${problems.length}`}
      </span>
      <span className="relative z-1 col-span-2 col-start-2 row-start-2 mt-2 flex flex-wrap gap-x-0.5 gap-y-[3px] justify-self-start px-3 sm:gap-x-[3px] md:col-span-1 md:col-start-3 md:row-start-1 md:mt-0">
        {problems?.map((problem) => (
          <ProblemChip
            contestRef={contestRef}
            isResultKnown={runs !== undefined}
            key={problem.id}
            problem={problem}
            run={results?.get(problem.id)}
          />
        ))}
      </span>
    </>
  );
};

const useContestRowData = (ref: ContestRef, preview: ContestPreview | undefined) => {
  const router = useRouterAdapter();
  const session = useSession(ref);
  const sessionHref = contestHref.problem(router.basePath, ref.contestId);
  const href =
    session === undefined
      ? buildQueryHref(
          contestHref.login(router.basePath),
          new URLSearchParams({ contestId: ref.contestId, next: sessionHref }),
        )
      : sessionHref;
  const legacyRef = preview === undefined ? ref : undefined;
  const status = useContestStatusQuery(legacyRef).data;
  const runs = useRunsQuery(legacyRef).data;
  return { href, status: preview?.data?.status ?? status, runs: preview?.data?.runs ?? runs };
};

const ContestRow = ({
  contest,
  group,
  now,
  preview,
}: {
  readonly contest: ContestSummary;
  readonly group: ContestGroup;
  readonly now: number;
  readonly preview: ContestPreview | undefined;
}): JSX.Element => {
  const router = useRouterAdapter();
  const Link = router.Link;
  const { href, status, runs } = useContestRowData(contest.ref, preview);
  const entry = status?.problems[0];

  return (
    <div
      className={`bj-row relative ${ROW_COLS} items-center border-b border-rule py-3 text-subhead md:py-3.5 md:text-body`}
    >
      <span className="row-span-3 self-start px-3 pt-px font-semibold text-muted md:row-span-1 md:self-center md:pt-0">
        {contest.ref.contestId}
      </span>
      <Link
        className={`min-w-0 px-3 after:absolute after:inset-0 ${group === "closed" ? "text-muted" : "text-ink"}`}
        onFocus={preloadMonaco}
        onMouseEnter={preloadMonaco}
        {...(entry !== undefined && { title: `Открыть задачу ${entry.shortName}` })}
        to={href}
      >
        {contest.title}
      </Link>
      {preview?.isError === true ? (
        <span className="col-span-2 col-start-2 row-start-2 px-3 text-footnote text-muted md:col-start-3 md:row-start-1">
          Прогресс недоступен
        </span>
      ) : (
        <ContestProgress contestRef={contest.ref} runs={runs} status={status} />
      )}
      <ContestTime
        contest={contest}
        group={group}
        notes={preview?.data?.deadlines ?? []}
        now={now}
      />
    </div>
  );
};

const TableHeader = ({ group }: { readonly group: ContestGroup }): JSX.Element => (
  <div
    className={`${ROW_COLS} hidden border-b border-[color-mix(in_srgb,var(--ink)_40%,transparent)] text-footnote font-semibold text-muted md:grid`}
  >
    <span className="px-3 py-2.5">№</span>
    <span className="px-3 py-2.5">Контест</span>
    <span className="px-3 py-2.5 md:col-start-3">Задачи</span>
    <span className="px-3 py-2.5 text-right md:col-start-4 md:row-start-1">Результат</span>
    <span className="px-3 py-2.5 text-right">{group === "upcoming" ? "Начало" : "Дедлайн"}</span>
  </div>
);

const ContestsSections = ({
  contests,
  now,
  previews,
}: {
  readonly previews: ReadonlyMap<string, ContestPreview>;
  readonly contests: readonly ContestSummary[];
  readonly now: number;
}): JSX.Element => {
  if (contests.length === 0) {
    return <Empty title="Контестов пока нет" />;
  }
  const summaries = contests.map((contest) => {
    const status = previews.get(contest.ref.contestId)?.data?.status;
    return { ...contest, ...status, title: contest.title };
  });
  const byGroup = Map.groupBy(summaries, (contest) =>
    contestGroup(contest, now, previews.size === 0 ? "open" : "unknown"),
  );
  const groups = [
    { type: "open", items: byGroup.get("open") ?? [] },
    { type: "unknown", items: byGroup.get("unknown") ?? [] },
    {
      type: "upcoming",
      items: (byGroup.get("upcoming") ?? []).toSorted(
        (a, b) => (a.startsAt ?? 0) - (b.startsAt ?? 0),
      ),
    },
    {
      type: "closed",
      items: (byGroup.get("closed") ?? []).toSorted((a, b) => (b.endsAt ?? 0) - (a.endsAt ?? 0)),
    },
  ] as const;

  return (
    <div className="flex flex-col gap-12">
      {groups
        .filter(({ items }) => items.length > 0)
        .map(({ type, items }) => (
          <section aria-label={CONTEST_GROUP_LABELS[type]} key={type}>
            <h2 className="m-0 mb-2 text-title3 font-semibold text-ink">
              {CONTEST_GROUP_LABELS[type]}
            </h2>
            <TableHeader group={type} />
            {items.map((contest) => (
              <ContestRow
                contest={contest}
                group={type}
                key={contest.ref.contestId}
                now={now}
                preview={previews.get(contest.ref.contestId)}
              />
            ))}
          </section>
        ))}
    </div>
  );
};

const useCatalogRedirect = ({
  contestId,
  isLinked,
  isCatalogUnavailable,
  requiresAccountLogin,
}: {
  readonly contestId: string | undefined;
  readonly isLinked: boolean;
  readonly isCatalogUnavailable: boolean;
  readonly requiresAccountLogin: boolean;
}) => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const hasSession =
    useSession({ instance: app.instance, contestId: contestId ?? "" }) !== undefined;
  const login = contestHref.login(router.basePath);
  let redirect = requiresAccountLogin ? login : undefined;
  if (contestId !== undefined && (isLinked || (!requiresAccountLogin && isCatalogUnavailable))) {
    const next = contestHref.runs(router.basePath, contestId);
    redirect = hasSession ? next : buildQueryHref(login, new URLSearchParams({ contestId, next }));
  }
  useEffect(() => {
    if (redirect !== undefined) {
      void navigate(redirect, { replace: true });
    }
  }, [navigate, redirect]);
  return redirect;
};

const useCatalogScreen = (defaultContestId?: string) => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const search = readSearchParams(router.useLocation().search);
  const linkedContestId = search.get("contestId") ?? search.get("contest_id");
  const accountUser = useAccountUser();
  const requiresAccountLogin = app.account !== undefined && accountUser === undefined;
  const catalogQuery = useCatalogQuery(!requiresAccountLogin && linkedContestId === null);
  const isCatalogUnavailable =
    app.account === undefined &&
    (app.provider.catalog === undefined || catalogQuery.data?.available === false);
  const contestId = [defaultContestId, linkedContestId, app.defaultContestId]
    .map((value) => value?.trim())
    .find((value) => value !== undefined && value.length > 0);
  const redirect = useCatalogRedirect({
    contestId,
    isLinked: linkedContestId !== null,
    isCatalogUnavailable,
    requiresAccountLogin,
  });
  return { accountUser, catalogQuery, isCatalogUnavailable, redirect };
};

/** Contest catalog screen with contextual entry when the provider has no catalog. */
export const ContestsView = ({ defaultContestId }: ContestsViewProps): JSX.Element | null => {
  const { accountUser, catalogQuery, isCatalogUnavailable, redirect } =
    useCatalogScreen(defaultContestId);
  const contests = catalogQuery.data?.available === true ? catalogQuery.data.contests : [];
  const previews = useAccountPreviews(redirect === undefined ? contests : [], accountUser);
  const now = useNow(contests.length > 0, 1000);

  useEffect(() => {
    document.title = isCatalogUnavailable
      ? "Каталог недоступен · Better Judge"
      : "Контесты · Better Judge";
  }, [isCatalogUnavailable]);

  if (redirect !== undefined) {
    return null;
  }
  if (isCatalogUnavailable) {
    return (
      <main className={`${LAYOUT_PAGE} pt-10 pb-24 sm:pt-14`}>
        <h1 className="m-0 mb-2 text-headline font-bold">Каталог недоступен</h1>
        <p className="text-muted">Открой контест по ссылке.</p>
      </main>
    );
  }
  if (catalogQuery.isPending) {
    return <ContestsSkeleton />;
  }
  if (catalogQuery.isError) {
    return (
      <PageQueryError
        error={catalogQuery.error}
        onRetry={() => {
          void catalogQuery.refetch();
        }}
      />
    );
  }

  return (
    <main className={`${LAYOUT_PAGE} pt-10 pb-24 sm:pt-14`}>
      <h1 className="m-0 mb-8 text-headline font-bold tracking-[-0.01em] text-ink">Контесты</h1>
      <ContestsSections contests={contests} now={now} previews={previews} />
    </main>
  );
};
