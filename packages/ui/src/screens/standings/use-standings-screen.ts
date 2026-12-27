import {
  type ContestRef,
  type ContestSession,
  hasDeferredDiscovery,
  isProviderError,
  type ProblemId,
  type Standings,
} from "@better-judge/contract";

import { useSession } from "../../app/contest-app-provider.tsx";
import {
  useContestStatusQuery,
  useStandingsAvailability,
  useStandingsQuery,
  useVariantQuery,
} from "../parts/session-queries.ts";
import { useRetainedFailure } from "../parts/use-retained-failure.ts";

const isWaiting = (query: { readonly isPending: boolean }, isEnabled: boolean): boolean =>
  isEnabled && query.isPending;

const publicationStatus = (publication: ContestSession["publication"]) => ({
  retry: publication?.retry,
  failure: publication?.snapshot()?.standingsFailure,
});

const useStandingsAvailabilityState = (contestRef: ContestRef) => {
  const session = useSession(contestRef);
  const standings = session?.standings;
  const hasPublishedTable = standings?.isAvailable !== undefined;
  const availability = useStandingsAvailability(hasPublishedTable ? contestRef : undefined);
  const isStatusNeeded = hasDeferredDiscovery(session) && standings === undefined;
  const shouldReadStatus = hasPublishedTable ? availability.data === true : isStatusNeeded;
  const status = useContestStatusQuery(shouldReadStatus ? contestRef : undefined);
  const isPending =
    isWaiting(availability, hasPublishedTable) || isWaiting(status, shouldReadStatus);
  return {
    availability,
    publication: publicationStatus(session?.publication),
    status,
    hasSession: session !== undefined,
    isPending,
    hasTable: standings !== undefined && availability.data !== false,
  };
};

const canReadTable = ({
  availability,
  status,
  hasTable,
  isPending,
}: ReturnType<typeof useStandingsAvailabilityState>): boolean =>
  hasTable && !isPending && !availability.isLoadingError && !status.isLoadingError;

type FailedQuery = {
  readonly error: unknown;
  readonly isRetrying: boolean;
  readonly refetch: () => Promise<unknown>;
};

const toFailedQuery = (
  failure: undefined | { readonly error: unknown },
  query: { readonly isFetching: boolean; readonly refetch: () => Promise<unknown> },
  retry?: () => Promise<void>,
): FailedQuery | undefined =>
  failure === undefined
    ? undefined
    : {
        error: failure.error,
        isRetrying: query.isFetching,
        refetch: async () => {
          if (
            isProviderError(failure.error) &&
            failure.error.requestDiagnostic?.source === "publication"
          ) {
            await retry?.();
          }
          await query.refetch();
        },
      };

type StandingsScreen = {
  readonly hasSession: boolean;
  readonly failedQuery: FailedQuery | undefined;
  readonly isPending: boolean;
  readonly isUnavailable: boolean;
  readonly table: Standings | undefined;
  readonly variant: readonly ProblemId[] | undefined;
};

export const useStandingsScreen = (contestRef: ContestRef): StandingsScreen => {
  const prerequisites = useStandingsAvailabilityState(contestRef);
  const { availability, status, hasSession, hasTable, isPending } = prerequisites;
  const canLoadTable = canReadTable(prerequisites);
  const tableRef = canLoadTable ? contestRef : undefined;
  const standings = useStandingsQuery(tableRef, status.data?.problems);
  const variant = useVariantQuery(tableRef);
  const retry = prerequisites.publication.retry;
  const failedQuery = [
    toFailedQuery(useRetainedFailure(availability), availability, retry),
    toFailedQuery(useRetainedFailure(status), status),
    toFailedQuery(useRetainedFailure(standings), standings, retry),
    toFailedQuery(prerequisites.publication.failure, standings, retry),
  ].find((query) => query !== undefined);
  const isLoading = !hasSession || isPending || isWaiting(standings, canLoadTable);
  return {
    hasSession,
    failedQuery,
    isPending: failedQuery === undefined && isLoading,
    isUnavailable: !isLoading && !hasTable && failedQuery === undefined,
    table: canLoadTable ? standings.data : undefined,
    variant: variant.data,
  };
};
