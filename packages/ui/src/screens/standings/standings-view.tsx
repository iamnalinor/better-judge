import { type JSX, useEffect, useMemo } from "react";

import type { ContestRef, ProblemId, Standings } from "@better-judge/contract";

import { useContestApp, useRouterAdapter, useSession } from "../../app/contest-app-provider.tsx";
import { Empty } from "../../kit/feedback/empty.tsx";
import { ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { StandingsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { Button } from "../../kit/primitives/button.tsx";
import { contestHref } from "../../router/paths.ts";
import { NotFoundView } from "../not-found/not-found-view.tsx";
import { describeUiError } from "../parts/error-view.ts";
import { parseContestRoute } from "../parts/route-params.ts";
import { useHasSession } from "../parts/session-guard.tsx";
import { useContestRef, useStandingsQuery, useVariantQuery } from "../parts/session-queries.ts";
import { StandingsHeader, StandingsRowView } from "./standings-row.tsx";

export type StandingsViewProps = {
  readonly contestId?: string;
};

const StandingsTable = ({
  standings,
  variantSet,
}: {
  readonly standings: Standings;
  readonly variantSet: ReadonlySet<ProblemId>;
}): JSX.Element => {
  if (standings.rows.length === 0) {
    return <Empty title="Результатов пока нет" />;
  }
  const hasVariant = variantSet.size > 0 && variantSet.size < standings.problems.length;
  const isByPoints = standings.rows.some((row) => row.score !== undefined);
  const hasPenalty = standings.rows.some((row) => row.penalty !== undefined);
  const cellWidth = isByPoints ? 36 : 32;

  return (
    <div className="overflow-x-auto">
      <div className="w-max min-w-full">
        <StandingsHeader
          cellWidth={cellWidth}
          hasPenalty={hasPenalty}
          hasVariant={hasVariant}
          isByPoints={isByPoints}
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
    const copy = describeUiError(standingsQuery.error);
    return (
      <main className={`${LAYOUT_PAGE} pt-8 pb-24`}>
        <ErrorPanel
          actions={
            <Button
              onClick={() => {
                void standingsQuery.refetch();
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

  const standings = standingsQuery.data;
  return (
    <main className={`${LAYOUT_PAGE} pt-10 pb-24 sm:pt-14`}>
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
      <StandingsTable standings={standings} variantSet={variantSet} />
    </main>
  );
};

/** Contest standings table; renders NotFoundView when `session.standings` is absent. */
export const StandingsView = ({
  contestId: contestIdProp,
}: StandingsViewProps): JSX.Element | null => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const contestId =
    contestIdProp ??
    parseContestRoute(router.useLocation().pathname, router.basePath).contestId ??
    app.defaultContestId;
  const contestRef = useContestRef(contestId);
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
