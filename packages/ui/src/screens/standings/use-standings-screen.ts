import {
  type ContestRef,
  hasDeferredDiscovery,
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

const isWaiting = (query: { readonly isPending: boolean }, isEnabled: boolean): boolean =>
  isEnabled && query.isPending;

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

type StandingsScreen = {
  readonly hasSession: boolean;
  readonly failedQuery:
    | undefined
    | {
        readonly error: unknown;
        readonly refetch: () => Promise<unknown>;
      };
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
  const failedQuery = [availability, status, standings].find((query) => query.isError);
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
