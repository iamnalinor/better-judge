import { runId as brandRunId, type RunId } from "@better-judge/contract";

import { useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { buildQueryHref, readSearchParams } from "../parts/route-params.ts";

export type WorkspaceTabState = {
  readonly leftTab: "desc" | "subs";
  readonly openRunId: null | RunId;
  readonly updateTabUrl: (tab: "desc" | "subs", run: null | RunId, shouldReplace?: boolean) => void;
};

export const useWorkspaceTabState = (): WorkspaceTabState => {
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const location = router.useLocation();
  const searchParams = readSearchParams(location.search);
  const leftTab: "desc" | "subs" = searchParams.get("tab") === "runs" ? "subs" : "desc";
  const openRunParam = searchParams.get("run");
  const openRunId: null | RunId =
    openRunParam !== null && openRunParam.length > 0 ? brandRunId(openRunParam) : null;

  const updateTabUrl = (tab: "desc" | "subs", run: null | RunId, shouldReplace = false): void => {
    const nextParams = new URLSearchParams();
    if (tab === "subs") {
      nextParams.set("tab", "runs");
    }
    if (run !== null) {
      nextParams.set("run", run);
    }
    void navigate(buildQueryHref(location.pathname, nextParams), { replace: shouldReplace });
  };

  return { leftTab, openRunId, updateTabUrl };
};
