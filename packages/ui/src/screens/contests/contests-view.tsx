import { useQuery } from "@tanstack/react-query";
import { type JSX, useEffect } from "react";

import type { ContestSummary } from "@better-judge/contract";

import { useContestApp, useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { Empty } from "../../kit/feedback/empty.tsx";
import { ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { ContestsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { Button } from "../../kit/primitives/button.tsx";
import { contestHref } from "../../router/paths.ts";
import { describeUiError } from "../parts/error-view.ts";
import { formatShortDate, formatTimeLeft } from "../parts/format.ts";
import { buildQueryHref, readSearchParams } from "../parts/route-params.ts";
import { useNow } from "../parts/use-now.ts";
import { ManualContestEntry } from "./manual-contest-entry.tsx";

export type ContestsViewProps = {
  readonly defaultContestId?: string;
};

type CatalogResult =
  | { readonly available: false }
  | { readonly available: true; readonly contests: readonly ContestSummary[] };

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

const ContestRow = ({
  contest,
  isClosed,
  now,
}: {
  readonly contest: ContestSummary;
  readonly isClosed: boolean;
  readonly now: number;
}): JSX.Element => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const Link = router.Link;
  const hasSession = app.getSession(contest.ref) !== undefined;
  const loginHref = buildQueryHref(
    contestHref.login(router.basePath),
    new URLSearchParams({ contestId: contest.ref.contestId }),
  );
  const href = hasSession ? contestHref.runs(router.basePath, contest.ref.contestId) : loginHref;

  return (
    <div
      className={`not-disabled:hover:bg-wash relative ${ROW_COLS} items-center border-b border-rule py-3 text-subhead md:py-3.5 md:text-body`}
    >
      <span className="px-3 font-semibold text-muted tabular-nums">{contest.ref.contestId}</span>
      <Link
        className={`min-w-0 truncate px-3 after:absolute after:inset-0 ${isClosed ? "text-muted" : "text-ink"}`}
        to={href}
      >
        {contest.title}
      </Link>
      <span className="px-3 text-right text-footnote whitespace-nowrap text-muted md:text-body">
        {formatContestEndLabel(contest.endsAt, isClosed, now)}
      </span>
    </div>
  );
};

const TableHeader = (): JSX.Element => (
  <div
    className={`${ROW_COLS} hidden border-b border-rule2 text-footnote font-semibold text-muted md:grid`}
  >
    <span className="px-3 py-2.5">№</span>
    <span className="px-3 py-2.5">Контест</span>
    <span className="px-3 py-2.5 text-right">Окончание</span>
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
  const open = contests.filter((item) => item.endsAt === undefined || item.endsAt > now);
  const closed = contests
    .filter((item) => item.endsAt !== undefined && item.endsAt <= now)
    .toSorted((a, b) => (b.endsAt ?? 0) - (a.endsAt ?? 0));

  return (
    <>
      {open.length > 0 && (
        <section>
          <h2 className="m-0 mb-2 text-title3 font-semibold text-ink">Идут</h2>
          <TableHeader />
          {open.map((contest) => (
            <ContestRow contest={contest} isClosed={false} key={contest.ref.contestId} now={now} />
          ))}
        </section>
      )}
      {closed.length > 0 && (
        <section className={open.length > 0 ? "mt-12" : ""}>
          <h2 className="m-0 mb-2 text-title3 font-semibold text-ink">Закрыты</h2>
          <TableHeader />
          {closed.map((contest) => (
            <ContestRow contest={contest} isClosed key={contest.ref.contestId} now={now} />
          ))}
        </section>
      )}
    </>
  );
};

const useCatalogQuery = () => {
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

  useEffect(() => {
    if (!isCatalogUnavailable || knownContestId === undefined) {
      return;
    }
    const targetRef = { instance: app.instance, contestId: knownContestId };
    const target =
      app.getSession(targetRef) === undefined
        ? buildQueryHref(
            contestHref.login(router.basePath),
            new URLSearchParams({ contestId: knownContestId }),
          )
        : contestHref.runs(router.basePath, knownContestId);
    void navigate(target, { replace: true });
  }, [app, isCatalogUnavailable, knownContestId, navigate, router.basePath]);
};

/** Contest catalog screen; redirects to login when catalog is unavailable and contestId is known, or prompts for manual input. */
export const ContestsView = ({ defaultContestId }: ContestsViewProps): JSX.Element | null => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const location = router.useLocation();

  const knownContestId =
    defaultContestId ?? readSearchParams(location.search).get("contestId") ?? app.defaultContestId;
  const catalogQuery = useCatalogQuery();
  const isCatalogUnavailable =
    app.provider.catalog === undefined ||
    (catalogQuery.data !== undefined && !catalogQuery.data.available);
  const contests = catalogQuery.data?.available === true ? catalogQuery.data.contests : [];
  const now = useNow(contests.length > 0, 1000);

  useCatalogRedirect(isCatalogUnavailable, knownContestId);
  useEffect(() => {
    document.title = "Контесты · Better Judge";
  }, []);

  if (isCatalogUnavailable) {
    return knownContestId === undefined ? <ManualContestEntry /> : null;
  }
  if (catalogQuery.isPending) {
    return <ContestsSkeleton />;
  }
  if (catalogQuery.isError) {
    const copy = describeUiError(catalogQuery.error);
    return (
      <main className={`${LAYOUT_PAGE} pt-8 pb-24`}>
        <ErrorPanel
          actions={
            <Button
              onClick={() => {
                void catalogQuery.refetch();
              }}
              variant="primary"
            >
              Повторить
            </Button>
          }
          description={copy.description}
          summary={copy.summary}
          title={copy.title}
        />
      </main>
    );
  }

  return (
    <main className={`${LAYOUT_PAGE} pt-10 pb-24 sm:pt-14`}>
      <h1 className="m-0 mb-8 text-headline font-bold tracking-[-0.01em] text-ink">Контесты</h1>
      <ContestsSections contests={contests} now={now} />
    </main>
  );
};
