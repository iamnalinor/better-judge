import { type JSX, useEffect, useMemo } from "react";

import type { ContestRef, ProblemId, Standings } from "@better-judge/contract";

import { useContestApp, useRouterAdapter, useSession } from "../../app/contest-app-provider.tsx";
import { Empty } from "../../kit/feedback/empty.tsx";
import { StandingsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { contestHref } from "../../router/paths.ts";
import { NotFoundView } from "../not-found/not-found-view.tsx";
import { PageQueryError } from "../parts/page-query-error.tsx";
import { useHasSession } from "../parts/session-guard.tsx";
import { useStandingsQuery, useVariantQuery } from "../parts/session-queries.ts";
import { useContestRoute } from "../parts/use-contest-route.ts";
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
  const maxWidth = Math.max(1088, tableWidth + (hasPenalty ? 72 : 0) + 48);
  return { cellWidth, hasPenalty, isByPoints, maxWidth, placeWidth };
};

const StandingsTable = ({
  layout,
  standings,
  variantSet,
}: {
  readonly layout: ReturnType<typeof standingsLayout>;
  readonly standings: Standings;
  readonly variantSet: ReadonlySet<ProblemId>;
}): JSX.Element => {
  if (standings.rows.length === 0) {
    return <Empty title="Результатов пока нет" />;
  }
  const hasVariant = variantSet.size > 0 && variantSet.size < standings.problems.length;
  const { cellWidth, hasPenalty, isByPoints, placeWidth } = layout;

  return (
    <div className="overflow-x-auto">
      <div className="w-max min-w-full">
        <StandingsHeader
          cellWidth={cellWidth}
          hasPenalty={hasPenalty}
          hasVariant={hasVariant}
          isByPoints={isByPoints}
          placeWidth={placeWidth}
          problems={standings.problems}
          variantSet={variantSet}
        />
        {standings.rows.map((row, idx) => (
          <StandingsRowView
            cellWidth={cellWidth}
            hasPenalty={hasPenalty}
            isByPoints={isByPoints}
            // eslint-disable-next-line @eslint-react/no-array-index-key -- standings rows may share display names
            key={`${row.displayName}-${idx}`}
            placeWidth={placeWidth}
            problems={standings.problems}
            row={row}
          />
        ))}
      </div>
    </div>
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
  return (
    <main
      className="mx-auto w-full px-4 pt-10 pb-24 sm:px-6 sm:pt-14"
      style={{ maxWidth: layout.maxWidth }}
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
      <StandingsTable layout={layout} standings={standings} variantSet={variantSet} />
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
