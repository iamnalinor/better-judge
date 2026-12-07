import { type JSX, type ReactNode, type Ref, useEffect, useMemo } from "react";

import type { ContestRef, ProblemId, Standings } from "@better-judge/contract";

import { useContestApp, useRouterAdapter, useSession } from "../../app/contest-app-provider.tsx";
import { Empty } from "../../kit/feedback/empty.tsx";
import { StandingsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { contestHref } from "../../router/paths.ts";
import { NotFoundView } from "../not-found/not-found-view.tsx";
import { plural } from "../parts/format.ts";
import { PageQueryError } from "../parts/page-query-error.tsx";
import { useHasSession } from "../parts/session-guard.tsx";
import { useStandingsQuery, useVariantQuery } from "../parts/session-queries.ts";
import { useContestRoute } from "../parts/use-contest-route.ts";
import { useStandingsPins } from "./standings-pins.ts";
import { StandingsHeader, StandingsRowView } from "./standings-row.tsx";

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

const RevealRowButton = ({ onClick }: { readonly onClick: () => void }): JSX.Element => (
  <button
    aria-label="Показать в таблице"
    className="absolute inset-0 w-full"
    onClick={onClick}
    title="Показать в таблице"
    type="button"
  />
);

type StandingsPinState = ReturnType<typeof useStandingsPins>;

const PinnedHeader = ({
  children,
  pin,
  ref,
}: {
  readonly children: ReactNode;
  readonly pin: NonNullable<StandingsPinState["headPin"]>;
  readonly ref: Ref<HTMLDivElement>;
}): JSX.Element => (
  <div aria-hidden="true" className="fixed z-20 overflow-hidden bg-paper" ref={ref} style={pin}>
    <div className="w-max min-w-full">{children}</div>
  </div>
);

const PinnedRow = ({
  children,
  pin,
  ref,
  reveal,
}: {
  readonly children: ReactNode;
  readonly pin: NonNullable<StandingsPinState["pin"]>;
  readonly ref: Ref<HTMLDivElement>;
  readonly reveal: () => void;
}): JSX.Element => (
  <div
    className={`fixed z-20 overflow-hidden border-rule ${pin.side === "top" ? "border-b" : "border-t"}`}
    ref={ref}
    style={{
      left: pin.left,
      width: pin.width,
      ...(pin.side === "top"
        ? { top: pin.top }
        : { bottom: 0, paddingBottom: "env(safe-area-inset-bottom)", background: "var(--paper)" }),
    }}
  >
    <div className="relative w-max min-w-full [&>div]:border-b-0">
      <div aria-hidden="true">{children}</div>
      <RevealRowButton onClick={reveal} />
    </div>
  </div>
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
    isHorizontal,
    meRef,
    pin,
    pinRef,
    reveal,
    syncX,
    tableRef,
  } = useStandingsPins(layout.minWidth);
  const hasVariant = variantSet.size > 0 && variantSet.size < standings.problems.length;
  const { cellWidth, hasPenalty, isByPoints, placeWidth } = layout;
  const columns = { cellWidth, hasPenalty, isByPoints, placeWidth, problems: standings.problems };
  const currentUser = standings.rows.find((row) => row.isCurrentUser);
  const header = <StandingsHeader {...columns} hasVariant={hasVariant} variantSet={variantSet} />;
  const ownRow =
    currentUser === undefined ? null : <StandingsRowView {...columns} row={currentUser} />;

  return (
    <>
      <div
        className={isHorizontal ? "overflow-x-auto" : "overflow-x-visible"}
        onScroll={syncX}
        ref={tableRef}
      >
        <div className="w-max min-w-full">
          <div
            className={isHorizontal ? undefined : "sticky top-(--header-h,61px) z-20"}
            ref={headRef}
          >
            {header}
          </div>
          {standings.rows.map((row, idx) => (
            <div
              className={
                row === currentUser && !isHorizontal
                  ? "sticky top-[calc(var(--header-h,61px)+var(--thead-h,38px))] bottom-0 z-10"
                  : undefined
              }
              // eslint-disable-next-line @eslint-react/no-array-index-key -- standings rows may share display names
              key={`${row.displayName}-${idx}`}
              ref={row === currentUser ? meRef : undefined}
            >
              <StandingsRowView {...columns} row={row} />
              {row === currentUser && !isHorizontal && <RevealRowButton onClick={reveal} />}
            </div>
          ))}
        </div>
      </div>
      {headPin !== null && (
        <PinnedHeader pin={headPin} ref={headPinRef}>
          {header}
        </PinnedHeader>
      )}
      {pin !== null && ownRow !== null && (
        <PinnedRow pin={pin} ref={pinRef} reveal={reveal}>
          {ownRow}
        </PinnedRow>
      )}
    </>
  );
};

const StandingsBody = ({ contestRef }: { readonly contestRef: ContestRef }): JSX.Element => {
  const standingsQuery = useStandingsQuery(contestRef);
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
  const assignedCount = variantSet.size;
  return (
    <main
      className="mx-auto w-full px-4 pt-10 pb-24 sm:px-6 sm:pt-14"
      style={{ maxWidth: layout.maxWidth }}
    >
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h1 className="m-0 text-headline font-bold tracking-[-0.01em] text-ink">Результаты</h1>
        {assignedCount > 0 && assignedCount < standings.problems.length && (
          <span className="text-footnote text-muted">
            {plural(assignedCount, ["Выделена", "Выделены", "Выделены"])} {assignedCount}{" "}
            {plural(assignedCount, [
              "назначенная задача",
              "назначенные задачи",
              "назначенных задач",
            ])}{" "}
            из {standings.problems.length}
          </span>
        )}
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
export const StandingsView = ({
  contestId: contestIdProp,
}: StandingsViewProps): JSX.Element | null => {
  const router = useRouterAdapter();
  const app = useContestApp();
  const { contestId, contestRef } = useContestRoute(contestIdProp);
  const hasSession = useHasSession(contestRef);
  const safeRef = contestRef ?? { instance: app.instance, contestId: "" };
  const hasStandingsFeature = useSession(safeRef)?.standings !== undefined;

  useEffect(() => {
    document.title = hasStandingsFeature
      ? "Результаты · Better Judge"
      : "Страница не найдена · Better Judge";
  }, [hasStandingsFeature]);

  if (contestId === undefined || contestRef === undefined) {
    return <NotFoundView title="Контест не найден" />;
  }
  if (!hasSession) {
    return null;
  }
  if (!hasStandingsFeature) {
    return (
      <NotFoundView
        actionLabel="К посылкам"
        actionTo={contestHref.runs(router.basePath, contestId)}
        note="В этом контесте таблица результатов недоступна."
        title="Результаты недоступны"
      />
    );
  }
  return <StandingsBody contestRef={contestRef} />;
};
