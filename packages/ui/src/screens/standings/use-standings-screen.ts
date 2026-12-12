import type { ContestRef } from "@better-judge/contract";

import { useSession } from "../../app/contest-app-provider.tsx";
import { useContestStatusQuery, useStandingsAvailability } from "../parts/session-queries.ts";

const isWaiting = (query: { readonly isPending: boolean }, isEnabled: boolean): boolean =>
  isEnabled && query.isPending;

type StandingsScreen = {
  readonly availability: ReturnType<typeof useStandingsAvailability>;
  readonly status: ReturnType<typeof useContestStatusQuery>;
  readonly isPending: boolean;
  readonly hasTable: boolean;
};

export const useStandingsScreen = (contestRef: ContestRef): StandingsScreen => {
  const session = useSession(contestRef);
  const standings = session?.standings;
  const hasPublishedTable = standings?.isAvailable !== undefined;
  const availability = useStandingsAvailability(hasPublishedTable ? contestRef : undefined);
  const shouldReadStatus = hasPublishedTable
    ? availability.data === true
    : session?.catalogStatus !== undefined && standings === undefined;
  const status = useContestStatusQuery(shouldReadStatus ? contestRef : undefined);
  const isPending =
    isWaiting(availability, hasPublishedTable) || isWaiting(status, shouldReadStatus);
  return {
    availability,
    status,
    isPending,
    hasTable: standings !== undefined && availability.data !== false,
  };
};
