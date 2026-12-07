import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  problemId as brandProblemId,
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
  useSession,
  useSessionUser,
} from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { findActiveRun } from "../parts/active-run.ts";
import {
  useContestStatusQuery,
  useDeadlinesQuery,
  useProblemQuery,
  useRunQuery,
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

export type WorkspaceModel = {
  readonly activeProblemId: ProblemId | undefined;
  readonly activeProblemSummary: ProblemSummary | undefined;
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
  readonly selectedLangId: LanguageId | undefined;
  readonly selectedLanguage: Language | undefined;
  readonly setCode: (code: string) => void;
  readonly setLanguageId: (id: LanguageId) => void;
  readonly statementQuery: UseQueryResult<Statement>;
  readonly statusQuery: UseQueryResult<ContestStatus>;
  readonly user: undefined | UserIdentity;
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

const useWorkspaceLanguages = (
  languages: readonly Language[] | undefined,
  allowed: readonly LanguageId[] | undefined,
  draftLanguage: LanguageId | undefined,
) => {
  const availableLanguages = useMemo(
    () => filterAllowedLanguages(languages ?? [], allowed ?? []),
    [allowed, languages],
  );
  const selectedLangId =
    draftLanguage !== undefined && availableLanguages.some((item) => item.id === draftLanguage)
      ? draftLanguage
      : availableLanguages[0]?.id;
  const selectedLanguage = availableLanguages.find((item) => item.id === selectedLangId);

  return { availableLanguages, selectedLangId, selectedLanguage };
};

const useProblemWorkspaceData = ({
  contestRef,
  rawProblemId,
  status,
  userId,
}: {
  readonly contestRef: ContestRef;
  readonly rawProblemId: string | undefined;
  readonly status: ContestStatus | undefined;
  readonly userId: string | undefined;
}) => {
  const problems = status?.problems ?? [];
  const activeProblemSummary =
    rawProblemId === undefined
      ? problems[0]
      : problems.find((item) => item.id === brandProblemId(rawProblemId));
  const activeProblemId = activeProblemSummary?.id;

  const problemQuery = useProblemQuery(contestRef, activeProblemId);
  const statementQuery = useStatementQuery(contestRef, activeProblemId);

  const draftKey =
    activeProblemId === undefined || userId === undefined
      ? ""
      : buildDraftKey(contestRef, activeProblemId, userId);
  const { draft, setCode, setLanguageId } = useProblemDraft(draftKey);

  const languages = useWorkspaceLanguages(
    status?.languages,
    problemQuery.data?.languages,
    draft.languageId,
  );

  return {
    activeProblemId,
    activeProblemSummary,
    ...languages,
    draft,
    draftKey,
    problemQuery,
    problems,
    setCode,
    setLanguageId,
    statementQuery,
  };
};

export const useWorkspaceModel = (
  contestRef: ContestRef,
  rawProblemId?: string,
  openRunId: null | RunId = null,
): WorkspaceModel => {
  const session = useSession(contestRef);
  const user = useSessionUser(contestRef);
  const statusQuery = useContestStatusQuery(contestRef);
  const allRunsQuery = useRunsQuery(contestRef);
  const deadlinesQuery = useDeadlinesQuery(contestRef);

  // One run is polled at a time: the submission opened in the panel while it is being judged,
  // otherwise the newest one that is. The detail panel observes the same run, so the statement tab
  // and the problem badges keep updating without a second request.
  const activeRun = useMemo(
    () => findActiveRun(allRunsQuery.data, openRunId),
    [allRunsQuery.data, openRunId],
  );
  useRunQuery(contestRef, activeRun?.id, {
    ...(activeRun !== undefined && { initialVerdict: activeRun.verdict }),
    poll: true,
  });

  const problem = useProblemWorkspaceData({
    contestRef,
    rawProblemId,
    status: statusQuery.data,
    userId: user?.id,
  });
  const problemRunsQuery = useRunsQuery(contestRef, problem.activeProblemId);

  const hasDeadlines = session?.deadlines !== undefined;
  const now = useNow(hasDeadlines, 60_000);
  const adjustedNow =
    statusQuery.data?.clockOffsetMs === undefined ? now : now + statusQuery.data.clockOffsetMs;

  return {
    ...problem,
    adjustedNow,
    allRunsQuery,
    deadlinesQuery,
    hasDeadlines,
    problemRunsQuery,
    statusQuery,
    user,
  };
};
