import { type JSX, useEffect, useRef, useState } from "react";

import type { ContestRef, ContestSummary, DeadlineNote } from "@better-judge/contract";

import {
  useAccountUser,
  useContestApp,
  useRouterAdapter,
  useSession,
} from "../../app/contest-app-provider.tsx";
import { useCatalogQuery } from "../../app/use-catalog-query.ts";
import { preloadMonaco } from "../../editor/monaco-loader.ts";
import { ERROR_PAGE_LAYOUT, ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { CONTEST_ROW_COLS, ContestsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { contestHref } from "../../router/paths.ts";
import { CopyIcon } from "../parts/copy-icon.tsx";
import { formatInlineError } from "../parts/error-view.ts";
import { PageQueryError } from "../parts/page-query-error.tsx";
import { buildQueryHref, readSearchParams } from "../parts/route-params.ts";
import { useContestStatusQuery, useRunsQuery } from "../parts/session-queries.ts";
import { useNow } from "../parts/use-now.ts";
import { ContestProgress } from "./contest-problem-chip.tsx";
import {
  compareContestDeadlines,
  type ContestPhase,
  contestPhase,
  ContestTime,
  displayDeadline,
} from "./contest-timing.tsx";
import { type ContestPreview, useAccountPreviews } from "./use-account-previews.ts";

export type ContestsViewProps = {
  readonly defaultContestId?: string;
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

const ContestProgressError = ({
  contestId,
  error,
}: {
  readonly contestId: string;
  readonly error: unknown;
}): JSX.Element => {
  const reason = formatInlineError(error);
  const errorRef = useRef<HTMLSpanElement>(null);
  const operation = /^\d{1,15}$/u.test(contestId)
    ? `Не удалось загрузить прогресс контеста №${contestId}`
    : "Не удалось загрузить прогресс контеста";
  return (
    <div className="col-span-2 col-start-2 row-start-2 flex min-w-0 items-center gap-2 px-3 text-footnote text-muted md:col-start-3 md:row-start-1">
      <span className="min-w-0 wrap-break-word" ref={errorRef} role="alert">
        {operation}. {reason}
      </span>
      <span className="relative z-10 shrink-0">
        <CopyIcon
          compact
          copySource={errorRef}
          text={`${operation}. ${reason}`}
          title="Скопировать ошибку"
        />
      </span>
    </div>
  );
};

const ContestRow = ({
  isLoading,
  contest,
  deadline,
  endsAt,
  now,
  phase,
  preview,
}: {
  readonly contest: ContestSummary;
  readonly isLoading: boolean;
  readonly deadline: DeadlineNote | undefined;
  readonly endsAt: number | undefined;
  readonly phase: ContestPhase;
  readonly now: number;
  readonly preview: ContestPreview | undefined;
}): JSX.Element => {
  const router = useRouterAdapter();
  const Link = router.Link;
  const { href, status, runs } = useContestRowData(contest.ref, preview);

  return (
    <div
      className={`bj-row relative ${CONTEST_ROW_COLS} items-center border-b border-rule py-3 text-subhead md:py-3.5 md:text-body`}
    >
      <span className="row-span-3 self-start px-3 pt-px font-semibold text-muted md:row-span-1 md:self-center md:pt-0">
        {contest.ref.contestId}
      </span>
      <Link
        className={`min-w-0 px-3 after:absolute after:inset-0 ${phase === "closed" ? "text-muted" : "text-ink"}`}
        onFocus={preloadMonaco}
        onMouseEnter={preloadMonaco}
        to={href}
      >
        {contest.title}
      </Link>

      {preview?.isError === true ? (
        <ContestProgressError contestId={contest.ref.contestId} error={preview.error} />
      ) : (
        <ContestProgress
          contestRef={contest.ref}
          isLoading={isLoading}
          phase={phase}
          runs={runs}
          status={status}
        />
      )}
      <ContestTime deadline={deadline} endsAt={endsAt} now={now} phase={phase} />
    </div>
  );
};

const TableHeader = (): JSX.Element => (
  <div
    className={`${CONTEST_ROW_COLS} hidden border-b border-[color-mix(in_srgb,var(--ink)_40%,transparent)] text-footnote font-semibold text-muted md:grid`}
  >
    <span className="px-3 py-2.5">№</span>
    <span className="px-3 py-2.5">Контест</span>
    <span className="px-3 py-2.5 md:col-start-3">Задачи</span>
    <span className="px-3 py-2.5 text-right md:col-start-4 md:row-start-1">Результат</span>
    <span className="px-3 py-2.5 text-right">Дедлайн</span>
  </div>
);

const ContestsTable = ({
  contests,
  now,
  previews,
}: {
  readonly previews: ReadonlyMap<string, ContestPreview>;
  readonly contests: readonly ContestSummary[];
  readonly now: number;
}): JSX.Element => {
  const [settledOrder, setSettledOrder] = useState<ReadonlyMap<string, number>>(() => new Map());
  const previewStates = [...previews.values()];
  // Keep the published order until every initial preview has either data or an error.
  const isLoading = previewStates.some((row) => row.data === undefined && !row.isError);
  const isRefreshing = previewStates.some((row) => row.isFetching);
  const pending = { data: undefined, error: null, isError: false, isFetching: true };
  const rows = contests.map((contest) => {
    const preview = isLoading ? pending : previews.get(contest.ref.contestId);
    const status = preview?.data?.status;
    const summary = { ...contest, ...status };
    const deadline = displayDeadline(preview?.data?.deadlines ?? [], now);
    const endsAt = deadline?.at ?? summary.endsAt;
    const phase = contestPhase(summary, now, previews.size === 0 ? "open" : "unknown");
    return { contest, deadline, endsAt, phase, preview };
  });
  const positionOf = (contest: ContestSummary) =>
    settledOrder.get(contest.ref.contestId) ?? settledOrder.size;
  const ordered = isLoading
    ? rows
    : rows.toSorted((a, b) =>
        isRefreshing && settledOrder.size > 0
          ? positionOf(a.contest) - positionOf(b.contest)
          : compareContestDeadlines(a.endsAt, b.endsAt, now),
      );
  // Cached rows can refresh independently. Keep their order until the refresh settles.
  const hasReordered =
    ordered.length !== settledOrder.size ||
    ordered.some(({ contest }, index) => positionOf(contest) !== index);
  if (!isLoading && !isRefreshing && hasReordered) {
    setSettledOrder(new Map(ordered.map(({ contest }, index) => [contest.ref.contestId, index])));
  }

  return (
    <section>
      <TableHeader />
      {ordered.map(({ contest, deadline, endsAt, phase, preview }) => (
        <ContestRow
          contest={contest}
          deadline={deadline}
          endsAt={endsAt}
          isLoading={isLoading}
          key={contest.ref.contestId}
          now={now}
          phase={phase}
          preview={preview}
        />
      ))}
    </section>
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
      <main className={ERROR_PAGE_LAYOUT}>
        <ErrorPanel description="Открой контест по ссылке." title="Каталог недоступен" />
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
        operation="Не удалось загрузить каталог контестов"
      />
    );
  }

  const isEmpty = contests.length === 0;
  return (
    <main className={`${LAYOUT_PAGE} pt-10 pb-24 sm:pt-14`}>
      <h1
        className={`m-0 ${isEmpty ? "mb-2" : "mb-8"} text-headline font-bold tracking-[-0.01em] text-ink`}
      >
        Контесты
      </h1>
      {isEmpty ? (
        <p className="m-0 text-footnote text-muted">Пока нет :(</p>
      ) : (
        <ContestsTable contests={contests} now={now} previews={previews} />
      )}
    </main>
  );
};
