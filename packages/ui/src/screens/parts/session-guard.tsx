import { useEffect } from "react";

import type { ContestRef } from "@better-judge/contract";

import { useRouterAdapter, useSession } from "../../app/contest-app-provider.tsx";
import { contestHref } from "../../router/paths.ts";
import { buildQueryHref, sanitizeNextPath } from "./route-params.ts";

/** Redirects to the login screen via RouterAdapter when there is no active session for the contest. */
export const useHasSession = (ref: ContestRef | undefined): boolean => {
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const location = router.useLocation();
  const safeRef = ref ?? { instance: { origin: "", entryPath: "" }, contestId: "" };
  const session = useSession(safeRef);
  const hasSession = ref !== undefined && session !== undefined;

  useEffect(() => {
    if (ref === undefined || hasSession) {
      return;
    }
    const params = new URLSearchParams();
    params.set("contestId", ref.contestId);
    const currentTarget = sanitizeNextPath(
      `${location.pathname}${location.search}${location.hash}`,
      router.basePath,
    );
    if (currentTarget !== null) {
      params.set("next", currentTarget);
    }
    void navigate(buildQueryHref(contestHref.login(router.basePath), params), { replace: true });
  }, [
    hasSession,
    location.hash,
    location.pathname,
    location.search,
    navigate,
    ref,
    router.basePath,
  ]);

  return hasSession;
};
