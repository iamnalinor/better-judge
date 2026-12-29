import { type CSSProperties, type JSX, type ReactNode, type Ref, useMemo } from "react";

import type { ContestRef, ProblemId, StandingRow, Standings } from "@better-judge/contract";

import {
  useAccountUser,
  useContestApp,
  useDocumentTitle,
  useRouterAdapter,
  useSessionUser,
} from "../../app/contest-app-provider.tsx";
import { Empty } from "../../kit/feedback/empty.tsx";
import { StandingsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { contestHref } from "../../router/paths.ts";
import { NotFoundView } from "../not-found/not-found-view.tsx";
import { PageQueryError } from "../parts/page-query-error.tsx";
import { ContestSessionGate } from "../parts/session-guard.tsx";
import { useContestRoute } from "../parts/use-contest-route.ts";
import { useStandingsPins } from "./standings-pins.ts";
import {
  StandingsHeader,
  standingsLayout,
  StandingsRowView,
  type StandingsRowViewProps,
} from "./standings-row.tsx";
import { useStandingsLoading } from "./use-standings-loading.ts";
import { useStandingsScreen } from "./use-standings-screen.ts";

export type StandingsViewProps = {
  readonly contestId?: string;
  /** A host may retain the source screen during the first 200 ms of a navigation. */
  readonly previousScreen?: ReactNode;
};

type StandingsPinState = ReturnType<typeof useStandingsPins>;

const HEAD_BORDER = "border-b border-[color-mix(in_srgb,var(--ink)_40%,transparent)]";

type PinnedCopiesProps = Pick<StandingsPinState, "headPin" | "pin"> & {
  readonly headCells: ReactNode;
  readonly headPinRef: Ref<HTMLDivElement>;
  readonly pinRef: Ref<HTMLDivElement>;
  readonly ownRow: StandingRow | undefined;
  readonly reveal: () => void;
  readonly rowColumns: Omit<StandingsRowViewProps, "row">;
};

/** Narrow screens fall back to fixed copies of the header and of the own row. */
const PinnedCopies = ({
  headCells,
  headPin,
  headPinRef,
  ownRow,
  pin,
  pinRef,
  reveal,
  rowColumns,
}: PinnedCopiesProps): JSX.Element => (
  <>
    {headPin !== null && (
      <div
        aria-hidden="true"
        className="fixed z-20 overflow-hidden bg-paper"
        ref={headPinRef}
        style={headPin}
      >
        <div className="w-max min-w-full">
          <div
            className={`flex items-stretch ${HEAD_BORDER} bg-paper text-footnote font-semibold text-muted`}
          >
            {headCells}
          </div>
        </div>
      </div>
    )}
    {pin !== null && ownRow !== undefined && (
      <div
        className={`fixed z-20 overflow-hidden border-rule ${pin.side === "top" ? "border-b" : "border-t"}`}
        ref={pinRef}
        style={{
          left: pin.left,
          width: pin.width,
          ...(pin.side === "top"
            ? { top: pin.top }
            : {
                bottom: 0,
                paddingBottom: "env(safe-area-inset-bottom)",
                background: "var(--paper)",
              }),
        }}
      >
        <div className="w-max min-w-full [&>div]:border-b-0">
          <StandingsRowView
            {...rowColumns}
            onClick={reveal}
            row={ownRow}
            title="Показать в таблице"
          />
        </div>
      </div>
    )}
  </>
);

const StandingsTable = ({
  layout,
  standings,
  variantSet,
}: {
  readonly layout: ReturnType<typeof standingsLayout>;
  readonly standings: Standings;
  readonly variantSet: ReadonlySet<ProblemId>;
}): JSX.Element => {
  const {
    headPin,
    headPinRef,
    headRef,
    isHorizontal: isScrollX,
    meRef,
    pin,
    pinRef,
    reveal,
    syncX,
    tableRef,
  } = useStandingsPins(layout.minWidth, standings.rows);
  const hasVariant = variantSet.size > 0 && variantSet.size < standings.problems.length;
  const { cellWidth, hasPenalty, isByPoints } = layout;
  const columns = {
    cellWidth,
    hasPenalty,
    isByPoints,
    isScrollX,
    problems: standings.problems,
  };
  const currentUser = standings.rows.find((row) => row.isCurrentUser);
  const headerCells = (
    <StandingsHeader {...columns} hasVariant={hasVariant} variantSet={variantSet} />
  );

  return (
    <>
      <div
        className={isScrollX ? "overflow-x-auto" : "overflow-x-visible"}
        onScroll={syncX}
        ref={tableRef}
      >
        <div className={isScrollX ? "w-max min-w-full" : "w-full"}>
          <div
            className={`flex items-stretch ${HEAD_BORDER} bg-paper text-footnote font-semibold text-muted ${isScrollX ? "" : "sticky z-20"}`}
            ref={headRef}
            style={isScrollX ? undefined : { top: "var(--header-h, 61px)" }}
          >
            {headerCells}
          </div>
          {standings.rows.map((row, idx) => {
            const isOwn = row === currentUser;
            return (
              <StandingsRowView
                // eslint-disable-next-line @eslint-react/no-array-index-key -- standings rows may share display names
                key={`${row.displayName}-${idx}`}
                {...columns}
                isStuck={isOwn && !isScrollX}
                row={row}
                {...(isOwn && !isScrollX && { onClick: reveal, title: "Показать в таблице" })}
                {...(isOwn && { ref: meRef })}
              />
            );
          })}
        </div>
      </div>
      <PinnedCopies
        headCells={headerCells}
        headPin={headPin}
        headPinRef={headPinRef}
        ownRow={currentUser}
        pin={pin}
        pinRef={pinRef}
        reveal={reveal}
        rowColumns={columns}
      />
    </>
  );
};

const StandingsBody = ({
  error,
  standings,
  variant,
}: {
  readonly error?: ReactNode;
  readonly standings: Standings;
  readonly variant: readonly ProblemId[] | undefined;
}): JSX.Element => {
  const variantSet = useMemo<ReadonlySet<ProblemId>>(() => new Set(variant), [variant]);
  const layout = standingsLayout(standings);
  return (
    <main
      className="mx-auto w-full px-4 pt-10 pb-24 sm:px-6 sm:pt-14"
      style={
        {
          "--penalty-w": `${layout.penaltyWidth}px`,
          "--place-w": `${layout.placeWidth}px`,
          maxWidth: layout.maxWidth,
        } as CSSProperties
      }
    >
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h1 className="m-0 text-headline font-bold tracking-[-0.01em] text-ink">Результаты</h1>
        {(standings.frozen || standings.virtual) && (
          <div className="flex flex-wrap gap-2 text-caption text-muted">
            {standings.frozen && (
              <span className="rounded-md bg-wash px-2.5 py-1">Таблица заморожена</span>
            )}
            {standings.virtual && (
              <span className="rounded-md bg-wash px-2.5 py-1">Виртуальное участие</span>
            )}
          </div>
        )}
      </div>
      {error}
      {standings.rows.length === 0 ? (
        <Empty title="Результатов пока нет" />
      ) : (
        <StandingsTable layout={layout} standings={standings} variantSet={variantSet} />
      )}
    </main>
  );
};

const StandingsContent = ({
  fallback,
  holdSkeleton,
  runsHref,
  screen,
}: {
  readonly fallback: ReactNode;
  readonly holdSkeleton: boolean;
  readonly runsHref: string;
  readonly screen: ReturnType<typeof useStandingsScreen>;
}): JSX.Element => {
  const { failedQuery, isUnavailable, table, variant } = screen;
  const error =
    failedQuery === undefined ? undefined : (
      <PageQueryError
        as={table === undefined ? "main" : "div"}
        error={failedQuery.error}
        isRetrying={failedQuery.isRetrying}
        onRetry={async () => await failedQuery.refetch()}
      />
    );
  if (table !== undefined && (!holdSkeleton || error !== undefined)) {
    return <StandingsBody error={error} standings={table} variant={variant} />;
  }
  if (error !== undefined) {
    return error;
  }
  return isUnavailable && !holdSkeleton ? (
    <NotFoundView
      actionLabel="К посылкам"
      actionTo={runsHref}
      note="В этом контесте таблица результатов недоступна."
      title="Результаты недоступны"
    />
  ) : (
    <>{fallback}</>
  );
};

const StandingsPage = ({
  contestRef,
  previousScreen,
}: {
  readonly contestRef: ContestRef;
  readonly previousScreen: ReactNode;
}): JSX.Element => {
  const { basePath } = useRouterAdapter();
  const screen = useStandingsScreen(contestRef);
  const { hasSession, isPending, isUnavailable } = screen;
  const { keepPreviousScreen, holdSkeleton } = useStandingsLoading(
    isPending,
    previousScreen !== undefined,
  );
  const fallback = keepPreviousScreen ? previousScreen : <StandingsSkeleton />;
  const readyTitle = isUnavailable ? "Страница не найдена" : "Результаты";
  useDocumentTitle(hasSession && !keepPreviousScreen ? readyTitle : undefined);
  return (
    <ContestSessionGate contestRef={contestRef} fallback={fallback}>
      <StandingsContent
        fallback={fallback}
        holdSkeleton={holdSkeleton}
        runsHref={contestHref.runs(basePath, contestRef.contestId)}
        screen={screen}
      />
    </ContestSessionGate>
  );
};

/** Contest standings table; renders NotFoundView when `session.standings` is absent. */
export const StandingsView = ({
  contestId: contestIdProp,
  previousScreen,
}: StandingsViewProps): JSX.Element => {
  const { contestId, contestRef } = useContestRoute(contestIdProp);
  const { instance } = useContestApp();
  const sessionUser = useSessionUser(contestRef ?? { instance, contestId: "" });
  const accountUser = useAccountUser();
  if (contestId === undefined || contestRef === undefined) {
    return <NotFoundView title="Контест не найден" />;
  }
  return (
    <StandingsPage
      contestRef={contestRef}
      key={JSON.stringify([contestRef, accountUser?.id ?? sessionUser?.id])}
      previousScreen={previousScreen}
    />
  );
};
