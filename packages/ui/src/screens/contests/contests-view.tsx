import { useQuery } from "@tanstack/react-query";
import { type JSX, useEffect } from "react";

import type { ContestSummary } from "@better-judge/contract";

import { useContestApp, useRouterAdapter, useSession } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { Empty } from "../../kit/feedback/empty.tsx";
import { ContestsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { contestHref } from "../../router/paths.ts";
import { formatShortDate, formatTimeLeft } from "../parts/format.ts";
import { PageQueryError } from "../parts/page-query-error.tsx";
import { buildQueryHref, readSearchParams } from "../parts/route-params.ts";
import { useNow } from "../parts/use-now.ts";
import { ManualContestEntry } from "./manual-contest-entry.tsx";

export type ContestsViewProps = {
  readonly defaultContestId?: string;
};

const ONE_DAY_MS = 24 * 3600 * 1000;
const ROW_COLS = "grid grid-cols-[56px_minmax(0,1fr)_auto] md:grid-cols-[72px_minmax(0,1fr)_180px]";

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
  const hasSession = useSession(contest.ref) !== undefined;
  const loginHref = buildQueryHref(
    contestHref.login(router.basePath),
    new URLSearchParams({ contestId: contest.ref.contestId }),
  );
  const href = hasSession ? contestHref.runs(router.basePath, contest.ref.contestId) : loginHref;

  return (
    <div
      className={`relative not-disabled:hover:bg-wash ${ROW_COLS} items-center border-b border-rule py-3 text-subhead md:py-3.5 md:text-body`}
    >
      <span className="px-3 font-semibold text-muted tabular-nums">{contest.ref.contestId}</span>
      <Link
        className={`min-w-0 truncate px-3 after:absolute after:inset-0 ${group === "closed" ? "text-muted" : "text-ink"}`}
        to={href}
      >
        {contest.title}
      </Link>
      <span className="px-3 text-right text-footnote whitespace-nowrap text-muted md:text-body">
        {contestRowTime(contest, group, now)}
      </span>
    </div>
  );
};

const TableHeader = ({ group }: { readonly group: ContestGroup }): JSX.Element => (
  <div
    className={`${ROW_COLS} hidden border-b border-rule2 text-footnote font-semibold text-muted md:grid`}
  >
    <span className="px-3 py-2.5">№</span>
    <span className="px-3 py-2.5">Контест</span>
    <span className="px-3 py-2.5 text-right">{group === "upcoming" ? "Начало" : "Окончание"}</span>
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

const useCatalogQuery = () => {
  type CatalogResult =
    | { readonly available: false }
    | { readonly available: true; readonly contests: readonly ContestSummary[] };
  const app = useContestApp();
  const hasCatalogFn = app.provider.catalog !== undefined;
  return useQuery<CatalogResult>({
    queryKey: contestQueryKeys.catalog(app.instance),
    enabled: hasCatalogFn,
    queryFn: async ({ signal }) => {
      if (app.provider.catalog === undefined) {
        return { available: false };
      }
      const feature = await app.provider.catalog(app.instance, signal);
      return feature === undefined
        ? { available: false }
        : { available: true, contests: await feature.load(signal) };
    },
  });
};

const useCatalogRedirect = (isCatalogUnavailable: boolean, knownContestId?: string): void => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();

  const targetRef = { instance: app.instance, contestId: knownContestId ?? "" };
  const hasSession = useSession(targetRef) !== undefined;

  useEffect(() => {
    if (!isCatalogUnavailable || knownContestId === undefined) {
      return;
    }
    const target = hasSession
      ? contestHref.runs(router.basePath, knownContestId)
      : buildQueryHref(
          contestHref.login(router.basePath),
          new URLSearchParams({ contestId: knownContestId }),
        );
    void navigate(target, { replace: true });
  }, [hasSession, isCatalogUnavailable, knownContestId, navigate, router.basePath]);
};

const useCatalogScreen = (defaultContestId?: string) => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const location = router.useLocation();

  const knownContestId = [
    defaultContestId,
    readSearchParams(location.search).get("contestId"),
    app.defaultContestId,
  ]
    .map((value) => value?.trim())
    .find((value) => value !== undefined && value.length > 0);
  const catalogQuery = useCatalogQuery();
  const isCatalogUnavailable =
    app.provider.catalog === undefined ||
    (catalogQuery.data !== undefined && !catalogQuery.data.available);
  const contests = catalogQuery.data?.available === true ? catalogQuery.data.contests : [];
  const now = useNow(contests.length > 0, 1000);

  useCatalogRedirect(isCatalogUnavailable, knownContestId);
  return { catalogQuery, contests, isCatalogUnavailable, knownContestId, now };
};

/** Contest catalog screen with a login or manual entry fallback. */
export const ContestsView = ({ defaultContestId }: ContestsViewProps): JSX.Element | null => {
  const { catalogQuery, contests, isCatalogUnavailable, knownContestId, now } =
    useCatalogScreen(defaultContestId);
  const isManualEntry = isCatalogUnavailable && knownContestId === undefined;
  useEffect(() => {
    document.title = isManualEntry ? "Открыть контест · Better Judge" : "Контесты · Better Judge";
  }, [isManualEntry]);

  if (isCatalogUnavailable) {
    return knownContestId === undefined ? <ManualContestEntry /> : null;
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
