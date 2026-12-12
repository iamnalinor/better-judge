import { type CSSProperties, type JSX, type ReactNode, type Ref, useEffect, useMemo } from "react";

import type {
  ContestRef,
  ProblemId,
  ProblemSummary,
  StandingRow,
  Standings,
} from "@better-judge/contract";

import { useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { Empty } from "../../kit/feedback/empty.tsx";
import { StandingsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { contestHref } from "../../router/paths.ts";
import { NotFoundView } from "../not-found/not-found-view.tsx";
import { PageQueryError } from "../parts/page-query-error.tsx";
import { ContestSessionGate } from "../parts/session-guard.tsx";
import { useStandingsQuery, useVariantQuery } from "../parts/session-queries.ts";
import { useContestRoute } from "../parts/use-contest-route.ts";
import { useStandingsPins } from "./standings-pins.ts";
import { StandingsHeader, StandingsRowView, type StandingsRowViewProps } from "./standings-row.tsx";
import { useStandingsScreen } from "./use-standings-screen.ts";

export type StandingsViewProps = {
  readonly contestId?: string;
};

const standingsLayout = ({ problems, rows }: Standings) => {
  const isByPoints = rows.some((row) => row.score !== undefined);
  const hasPenalty = rows.some((row) => row.penalty !== undefined);
  const cellWidth = isByPoints ? 36 : 32;
  let placeLength = 2;
  for (const row of rows) {
    placeLength = Math.max(placeLength, row.place?.length ?? 0);
  }
  const placeWidth = placeLength * 10 + 28;
  // Same columns and desktop gutters as the prototype.
  const tableWidth = placeWidth + 176 + 24 + problems.length * (cellWidth + 3) + 68;
  const minWidth = tableWidth + (hasPenalty ? 72 : 0);
  const maxWidth = Math.max(1088, minWidth + 48);
  return { cellWidth, hasPenalty, isByPoints, maxWidth, minWidth, placeWidth };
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
  } = useStandingsPins(layout.minWidth);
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
        <div className="w-max min-w-full">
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
  contestRef,
  problems,
}: {
  readonly contestRef: ContestRef;
  readonly problems: readonly ProblemSummary[] | undefined;
}): JSX.Element => {
  const standingsQuery = useStandingsQuery(contestRef, problems);
  const variantQuery = useVariantQuery(contestRef);
  const variantSet = useMemo<ReadonlySet<ProblemId>>(
    () => (variantQuery.data === undefined ? new Set() : new Set(variantQuery.data)),
    [variantQuery.data],
  );

  if (standingsQuery.isPending) {
    return <StandingsSkeleton />;
  }
  if (standingsQuery.isError) {
    return (
      <PageQueryError
        error={standingsQuery.error}
        onRetry={() => {
          void standingsQuery.refetch();
        }}
      />
    );
  }

  const standings = standingsQuery.data;
  const layout = standingsLayout(standings);
  return (
    <main
      className="mx-auto w-full px-4 pt-10 pb-24 sm:px-6 sm:pt-14"
      style={{ "--place-w": `${layout.placeWidth}px`, maxWidth: layout.maxWidth } as CSSProperties}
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
      {standings.rows.length === 0 ? (
        <Empty title="Результатов пока нет" />
      ) : (
        <StandingsTable layout={layout} standings={standings} variantSet={variantSet} />
      )}
    </main>
  );
};

/** Contest standings table; renders NotFoundView when `session.standings` is absent. */
export const StandingsView = ({ contestId: contestIdProp }: StandingsViewProps): JSX.Element => {
  const { contestId, contestRef } = useContestRoute(contestIdProp);
  if (contestId === undefined || contestRef === undefined) {
    return <NotFoundView title="Контест не найден" />;
  }
  return (
    <ContestSessionGate contestRef={contestRef} fallback={<StandingsSkeleton />}>
      <StandingsWithSession contestRef={contestRef} />
    </ContestSessionGate>
  );
};

const StandingsWithSession = ({ contestRef }: { readonly contestRef: ContestRef }): JSX.Element => {
  const router = useRouterAdapter();
  const { availability, status, isPending, hasTable } = useStandingsScreen(contestRef);
  const isUnavailable = !isPending && !hasTable && !status.isError;
  useEffect(() => {
    document.title = isUnavailable
      ? "Страница не найдена · Better Judge"
      : "Результаты · Better Judge";
  }, [isUnavailable]);
  if (availability.isError) {
    return (
      <PageQueryError
        error={availability.error}
        onRetry={() => {
          void availability.refetch();
        }}
      />
    );
  }
  if (status.isError) {
    return (
      <PageQueryError
        error={status.error}
        onRetry={() => {
          void status.refetch();
        }}
      />
    );
  }
  if (isPending) {
    return <StandingsSkeleton />;
  }
  if (isUnavailable) {
    return (
      <NotFoundView
        actionLabel="К посылкам"
        actionTo={contestHref.runs(router.basePath, contestRef.contestId)}
        note="В этом контесте таблица результатов недоступна."
        title="Результаты недоступны"
      />
    );
  }
  return <StandingsBody contestRef={contestRef} problems={status.data?.problems} />;
};
