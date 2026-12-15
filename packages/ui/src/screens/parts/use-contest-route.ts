import { useMemo } from "react";

import type { ContestRef } from "@better-judge/contract";

import { useContestApp, useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { parseContestRoute, type ParsedContestRoute } from "./route-params.ts";

export const useContestRoute = (
  contestIdProp: string | undefined,
): {
  readonly contestId: string | undefined;
  readonly contestRef: ContestRef | undefined;
  readonly parsedRoute: ParsedContestRoute;
} => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const { pathname } = router.useLocation();
  const parsedRoute = parseContestRoute(pathname, router.basePath);
  const contestId = contestIdProp ?? parsedRoute.contestId ?? app.defaultContestId;
  const contestRef = useMemo(
    () => (contestId === undefined ? undefined : { instance: app.instance, contestId }),
    [app.instance, contestId],
  );
  return { contestId, contestRef, parsedRoute };
};
