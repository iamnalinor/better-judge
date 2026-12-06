import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  problemId as brandProblemId,
  runId as brandRunId,
  type ContestRef,
  type ContestStatus,
  type DeadlineNote,
  type Language,
  type LanguageId,
  type ProblemDetails,
  type ProblemId,
  type ProblemSummary,
  type RunId,
  type RunSummary,
  type Statement,
  type SubmitReceipt,
  type UserIdentity,
} from "@better-judge/contract";

import {
  useContestApp,
  useContestMutation,
  useRouterAdapter,
  useSession,
  useSessionUser,
} from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { buildQueryHref, readSearchParams } from "../parts/route-params.ts";
import {
  useContestStatusQuery,
  useDeadlinesQuery,
  useProblemQuery,
  useRunsQuery,
  useStatementQuery,
} from "../parts/session-queries.ts";
import { useNow } from "../parts/use-now.ts";
import { buildDraftKey, loadProblemDraft, saveProblemDraft } from "./drafts.ts";

export type WorkspaceDraftState = {
  readonly key: string;
  readonly code: string;
  readonly languageId?: LanguageId;
};

export type SubmitVariables = {
  readonly problemId: ProblemId;
  readonly languageId: LanguageId;
  readonly source: string;
};

export type WorkspaceTabState = {
  readonly leftTab: "desc" | "subs";
  readonly openRunId: null | RunId;
  readonly updateTabUrl: (tab: "desc" | "subs", run: null | RunId, shouldReplace?: boolean) => void;
};

export type WorkspaceModel = {
  readonly activeProblemId?: ProblemId;
  readonly activeProblemSummary?: ProblemSummary;
  readonly adjustedNow: number;
  readonly allRunsQuery: UseQueryResult<readonly RunSummary[]>;
  readonly availableLanguages: readonly Language[];
  readonly deadlinesQuery: UseQueryResult<readonly DeadlineNote[]>;
  readonly draft: WorkspaceDraftState;
  readonly draftKey: string;
  readonly hasDeadlines: boolean;
  readonly problemQuery: UseQueryResult<ProblemDetails>;
  readonly problemRunsQuery: UseQueryResult<readonly RunSummary[]>;
  readonly problems: readonly ProblemSummary[];
  readonly selectedLangId?: LanguageId;
  readonly selectedLanguage?: Language;
  readonly setCode: (code: string) => void;
  readonly setLanguageId: (id: LanguageId) => void;
  readonly statementQuery: UseQueryResult<Statement>;
  readonly statusQuery: UseQueryResult<ContestStatus>;
  readonly user?: UserIdentity;
};

export const latestRunByProblem = (
  runs: readonly RunSummary[],
): ReadonlyMap<ProblemId, RunSummary> => {
  const map = new Map<ProblemId, RunSummary>();
  for (const run of runs) {
    const existing = map.get(run.problemId);
    if (existing === undefined || run.submittedAt >= existing.submittedAt) {
      map.set(run.problemId, run);
    }
  }
  return map;
};

export const useIsWideViewport = (): boolean => {
  const query = "(min-width: 1024px)";
  const [isMatches, setIsMatches] = useState(
    () => typeof globalThis.matchMedia !== "function" || globalThis.matchMedia(query).matches,
  );
  useEffect(() => {
    if (typeof globalThis.matchMedia !== "function") {
      return;
    }
    const mq = globalThis.matchMedia(query);
    const onChange = (): void => {
      setIsMatches(mq.matches);
    };
    mq.addEventListener("change", onChange);
    return () => {
      mq.removeEventListener("change", onChange);
    };
  }, []);
  return isMatches;
};

export const useProblemDraft = (
  draftKey: string,
): {
  readonly draft: WorkspaceDraftState;
  readonly setCode: (code: string) => void;
  readonly setLanguageId: (id: LanguageId) => void;
} => {
  const [draft, setDraft] = useState<WorkspaceDraftState>({ key: "", code: "" });
  if (draftKey.length > 0 && draft.key !== draftKey) {
    const restored = loadProblemDraft(draftKey);
    setDraft({
      key: draftKey,
      code: restored?.code ?? "",
      ...(restored?.languageId !== undefined && { languageId: restored.languageId }),
    });
  }
  return {
    draft,
    setCode: (nextCode) => {
      setDraft((prev) => {
        if (draftKey.length > 0) {
          saveProblemDraft(draftKey, {
            code: nextCode,
            ...(prev.languageId !== undefined && { languageId: prev.languageId }),
          });
        }
        return { ...prev, code: nextCode };
      });
    },
    setLanguageId: (nextLangId) => {
      setDraft((prev) => {
        if (draftKey.length > 0) {
          saveProblemDraft(draftKey, { code: prev.code, languageId: nextLangId });
        }
        return { ...prev, languageId: nextLangId };
      });
    },
  };
};

const filterAllowedLanguages = (
  all: readonly Language[],
  allowedIds: readonly LanguageId[],
): readonly Language[] => {
  if (allowedIds.length === 0) {
    return all;
  }
  const allowed = new Set(allowedIds);
  return all.filter((item) => allowed.has(item.id));
};

export const useSubmitAction = (options: {
  readonly contestRef: ContestRef;
  readonly activeProblemId?: ProblemId;
  readonly userId?: string;
  readonly onSubmitted: (runId: RunId) => void;
}): {
  readonly isJustSent: boolean;
  readonly mutation: UseMutationResult<SubmitReceipt, Error, SubmitVariables>;
} => {
  const app = useContestApp();
  const [isJustSent, setIsJustSent] = useState(false);
  const timerRef = useRef<null | ReturnType<typeof setTimeout>>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  // Submit NEVER retries automatically (useContestMutation enforces retry: false; runWithSession omits retryOnSessionExpired).
  const mutation = useContestMutation<SubmitReceipt, Error, SubmitVariables>({
    mutationFn: async (input) =>
      await app.runWithSession(
        options.contestRef,
        async (active, sig) => await active.submit(input, sig),
      ),
    onSuccess: (receipt) => {
      if (options.userId !== undefined && options.activeProblemId !== undefined) {
        void app.queryClient.invalidateQueries({
          queryKey: contestQueryKeys.runs(options.contestRef, options.userId),
        });
        void app.queryClient.invalidateQueries({
          queryKey: contestQueryKeys.runs(
            options.contestRef,
            options.userId,
            options.activeProblemId,
          ),
        });
      }
      setIsJustSent(true);
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        setIsJustSent(false);
        timerRef.current = null;
      }, 1100);
      options.onSubmitted(receipt.runId);
    },
  });

  return { isJustSent, mutation };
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

export const useWorkspaceModel = (
  contestRef: ContestRef,
  rawProblemId?: string,
): WorkspaceModel => {
  const session = useSession(contestRef);
  const user = useSessionUser(contestRef);
  const statusQuery = useContestStatusQuery(contestRef);
  const allRunsQuery = useRunsQuery(contestRef);
  const deadlinesQuery = useDeadlinesQuery(contestRef);

  const problems = statusQuery.data?.problems ?? [];
  const activeProblemSummary =
    rawProblemId === undefined
      ? problems[0]
      : problems.find((item) => item.id === brandProblemId(rawProblemId));
  const activeProblemId = activeProblemSummary?.id;

  const problemQuery = useProblemQuery(contestRef, activeProblemId);
  const statementQuery = useStatementQuery(contestRef, activeProblemId);
  const problemRunsQuery = useRunsQuery(contestRef, activeProblemId);

  const draftKey =
    activeProblemId === undefined || user === undefined
      ? ""
      : buildDraftKey(contestRef, activeProblemId, user.id);
  const { draft, setCode, setLanguageId } = useProblemDraft(draftKey);

  const availableLanguages = useMemo(
    () =>
      filterAllowedLanguages(statusQuery.data?.languages ?? [], problemQuery.data?.languages ?? []),
    [problemQuery.data?.languages, statusQuery.data?.languages],
  );
  const selectedLangId =
    draft.languageId !== undefined &&
    availableLanguages.some((item) => item.id === draft.languageId)
      ? draft.languageId
      : availableLanguages[0]?.id;
  const selectedLanguage = availableLanguages.find((item) => item.id === selectedLangId);

  const hasDeadlines = session?.deadlines !== undefined;
  const now = useNow(hasDeadlines, 60_000);
  const adjustedNow =
    statusQuery.data?.clockOffsetMs === undefined ? now : now + statusQuery.data.clockOffsetMs;

  return {
    ...(activeProblemId !== undefined && { activeProblemId }),
    ...(activeProblemSummary !== undefined && { activeProblemSummary }),
    adjustedNow,
    allRunsQuery,
    availableLanguages,
    deadlinesQuery,
    draft,
    draftKey,
    hasDeadlines,
    problemQuery,
    problemRunsQuery,
    problems,
    ...(selectedLangId !== undefined && { selectedLangId }),
    ...(selectedLanguage !== undefined && { selectedLanguage }),
    setCode,
    setLanguageId,
    statementQuery,
    statusQuery,
    ...(user !== undefined && { user }),
  };
};
