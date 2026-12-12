import { type JSX, useEffect } from "react";

import type { ContestRef, ContestStatus, ContestSummary, RunSummary } from "@better-judge/contract";

import { useContestApp, useRouterAdapter, useSession } from "../../app/contest-app-provider.tsx";
import { useCatalogQuery } from "../../app/use-catalog-query.ts";
import { preloadMonaco } from "../../editor/monaco-loader.ts";
import { Empty } from "../../kit/feedback/empty.tsx";
import { ContestsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { contestHref } from "../../router/paths.ts";
import { summarizeProgress } from "../parts/contest-progress.ts";
import { formatShortDate, formatTimeLeft } from "../parts/format.ts";
import { PageQueryError } from "../parts/page-query-error.tsx";
import { problemResults } from "../parts/problem-results.ts";
import { buildQueryHref, readSearchParams } from "../parts/route-params.ts";
import { useContestStatusQuery, useRunsQuery } from "../parts/session-queries.ts";
import { useNow } from "../parts/use-now.ts";
import { ProblemChip } from "./contest-problem-chip.tsx";

export type ContestsViewProps = {
  readonly defaultContestId?: string;
};

const ONE_DAY_MS = 24 * 3600 * 1000;
const ROW_COLS =
  "grid grid-cols-[48px_minmax(0,1fr)_auto] md:grid-cols-[56px_minmax(0,1fr)_300px_88px_148px] lg:grid-cols-[72px_minmax(0,1fr)_336px_108px_148px]";

const formatContestEndLabel = (
  endsAt: number | undefined,
  isClosed: boolean,
  now: number,
): string => {
  if (endsAt === undefined) {
    return "—";
  }
  return !isClosed && endsAt - now < ONE_DAY_MS
    ? formatTimeLeft(endsAt, now)
    : formatShortDate(endsAt);
};

type ContestGroup = "closed" | "open" | "upcoming";

const contestGroup = ({ startsAt, endsAt }: ContestSummary, now: number): ContestGroup => {
  if (endsAt !== undefined && endsAt <= now) {
    return "closed";
  }
  return startsAt !== undefined && startsAt > now ? "upcoming" : "open";
};

const CONTEST_GROUP_LABELS: Readonly<Record<ContestGroup, string>> = {
  upcoming: "Предстоящие",
  open: "Идут",
  closed: "Закрыты",
};

const contestRowTime = (contest: ContestSummary, group: ContestGroup, now: number): string =>
  group === "upcoming" && contest.startsAt !== undefined
    ? formatShortDate(contest.startsAt)
    : formatContestEndLabel(contest.endsAt, group === "closed", now);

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
            key={problem.id}
            problem={problem}
            run={results?.get(problem.id)}
          />
        ))}
      </span>
    </>
  );
};

const ContestRow = ({
  contest,
  group,
  now,
}: {
  readonly contest: ContestSummary;
  readonly group: ContestGroup;
  readonly now: number;
}): JSX.Element => {
  const router = useRouterAdapter();
  const Link = router.Link;
  const session = useSession(contest.ref);
  const sessionHref = contestHref.problem(router.basePath, contest.ref.contestId);
  const loginHref = buildQueryHref(
    contestHref.login(router.basePath),
    new URLSearchParams({ contestId: contest.ref.contestId, next: sessionHref }),
  );
  const status = useContestStatusQuery(contest.ref).data;
  const runs = useRunsQuery(contest.ref).data;
  const href = session === undefined ? loginHref : sessionHref;
  const entry = status?.problems[0];
  const hasCountdown =
    group === "open" && contest.endsAt !== undefined && contest.endsAt - now < ONE_DAY_MS;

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
      <ContestProgress contestRef={contest.ref} runs={runs} status={status} />
      <span className="col-span-2 col-start-2 row-start-3 mt-1.5 px-3 text-footnote text-muted md:col-span-1 md:col-start-5 md:row-start-1 md:mt-0 md:text-right md:text-body md:whitespace-nowrap">
        <span className={hasCountdown ? "font-semibold text-ink" : ""}>
          {contestRowTime(contest, group, now)}
        </span>
      </span>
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
}: {
  readonly contests: readonly ContestSummary[];
  readonly now: number;
}): JSX.Element => {
  if (contests.length === 0) {
    return <Empty title="Контестов пока нет" />;
  }
  const byGroup = Map.groupBy(contests, (contest) => contestGroup(contest, now));
  const groups = [
    { type: "open", items: byGroup.get("open") ?? [] },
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
              <ContestRow contest={contest} group={type} key={contest.ref.contestId} now={now} />
            ))}
          </section>
        ))}
    </div>
  );
};

const useCatalogRedirect = (shouldOpenContest: boolean, knownContestId?: string): void => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();

  const targetRef = { instance: app.instance, contestId: knownContestId ?? "" };
  const hasSession = useSession(targetRef) !== undefined;

  useEffect(() => {
    if (!shouldOpenContest || knownContestId === undefined) {
      return;
    }
    const target = hasSession
      ? contestHref.runs(router.basePath, knownContestId)
      : buildQueryHref(
          contestHref.login(router.basePath),
          new URLSearchParams({ contestId: knownContestId }),
        );
    void navigate(target, { replace: true });
  }, [hasSession, shouldOpenContest, knownContestId, navigate, router.basePath]);
};

const useCatalogScreen = (defaultContestId?: string) => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const location = router.useLocation();

  const search = readSearchParams(location.search);
  const linkedContestId = search.get("contestId") ?? search.get("contest_id");
  const knownContestId = [defaultContestId, linkedContestId, app.defaultContestId]
    .map((value) => value?.trim())
    .find((value) => value !== undefined && value.length > 0);
  const catalogQuery = useCatalogQuery();
  const isCatalogUnavailable =
    app.provider.catalog === undefined ||
    (catalogQuery.data !== undefined && !catalogQuery.data.available);
  const contests = catalogQuery.data?.available === true ? catalogQuery.data.contests : [];
  const now = useNow(contests.length > 0, 1000);

  useCatalogRedirect(isCatalogUnavailable || linkedContestId !== null, knownContestId);
  return { catalogQuery, contests, isCatalogUnavailable, knownContestId, now };
};

/** Contest catalog screen with contextual entry when the provider has no catalog. */
export const ContestsView = ({ defaultContestId }: ContestsViewProps): JSX.Element | null => {
  const { catalogQuery, contests, isCatalogUnavailable, knownContestId, now } =
    useCatalogScreen(defaultContestId);
  const isNeedsContestLink = isCatalogUnavailable && knownContestId === undefined;
  useEffect(() => {
    document.title = isNeedsContestLink
      ? "Каталог недоступен · Better Judge"
      : "Контесты · Better Judge";
  }, [isNeedsContestLink]);

  if (isCatalogUnavailable) {
    return isNeedsContestLink ? (
      <main className={`${LAYOUT_PAGE} pt-10 pb-24 sm:pt-14`}>
        <h1 className="m-0 mb-2 text-headline font-bold">Каталог недоступен</h1>
        <p className="text-muted">Открой контест по ссылке.</p>
      </main>
    ) : null;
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
      <ContestsSections contests={contests} now={now} />
    </main>
  );
};
