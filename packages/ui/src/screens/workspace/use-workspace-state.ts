import type { UseQueryResult } from "@tanstack/react-query";

import { useEffect, useMemo, useState } from "react";

import {
  problemId as brandProblemId,
  type ContestRef,
  type ContestStatus,
  type DeadlineNote,
  hasDeferredDiscovery,
  type Language,
  type LanguageId,
  type ProblemDetails,
  type ProblemId,
  type ProblemSummary,
  type RunId,
  type RunSummary,
  type Statement,
  type UserIdentity,
} from "@better-judge/contract";

import { useSession, useSessionUser } from "../../app/contest-app-provider.tsx";
import { useWorkspaceRunPolling } from "../parts/active-run.ts";
import {
  useContestStatusQuery,
  useDeadlinesQuery,
  useProblemQuery,
  useRunsQuery,
  useStatementQuery,
  useVariantQuery,
} from "../parts/session-queries.ts";
import { useNow } from "../parts/use-now.ts";
import { variantProblems } from "../parts/variant-problems.ts";
import {
  buildDraftKey,
  isStarterTemplate,
  starterTemplate,
  useProblemDraft,
  type WorkspaceDraftState,
} from "./drafts.ts";
import { type SidebarResults, useSidebarResults } from "./use-sidebar-results.ts";
import { entryProblem } from "./workspace-entry.ts";

export type WorkspaceModel = {
  readonly isDeferred: boolean;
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
  readonly sidebar: SidebarResults;
  readonly problems: readonly ProblemSummary[];
  readonly selectedLangId: LanguageId | undefined;
  readonly selectedLanguage: Language | undefined;
  readonly setCode: (code: string) => void;
  readonly setLanguageId: (id: LanguageId, code?: string) => void;
  readonly statementQuery: UseQueryResult<Statement>;
  readonly statusQuery: UseQueryResult<ContestStatus>;
  readonly user: undefined | UserIdentity;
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

const filterAllowedLanguages = (
  all: readonly Language[],
  allowedIds: readonly LanguageId[],
): readonly Language[] => {
  const allowed = new Set(allowedIds);
  return all.filter((item) => allowed.has(item.id));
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
  canResumeWhileRunsLoad,
  contestRef,
  rawProblemId,
  problems,
  runs,
  status,
  userId,
}: {
  readonly canResumeWhileRunsLoad: boolean;
  readonly contestRef: ContestRef;
  readonly rawProblemId: string | undefined;
  readonly problems: readonly ProblemSummary[];
  readonly runs: readonly RunSummary[] | undefined;
  readonly status: ContestStatus | undefined;
  readonly userId: string | undefined;
}) => {
  const activeProblemSummary =
    rawProblemId === undefined
      ? entryProblem({ ref: contestRef, userId, problems, runs, canResumeWhileRunsLoad })
      : status?.problems.find((item) => item.id === brandProblemId(rawProblemId));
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

  const code = draft.code ?? starterTemplate(languages.selectedLanguage);
  return {
    activeProblemId,
    activeProblemSummary,
    ...languages,
    draft: { ...draft, code },
    draftKey,
    problemQuery,
    problems,
    setCode,
    setLanguageId: (id: LanguageId, uploadedSource?: string) => {
      const language = languages.availableLanguages.find((item) => item.id === id);
      const isReplaceable =
        code.trim() === "" || isStarterTemplate(code) || draft.code === undefined;
      setLanguageId(id, uploadedSource ?? (isReplaceable ? starterTemplate(language) : code));
    },
    statementQuery,
  };
};

const useWorkspaceProblems = (
  ref: ContestRef,
  status: ContestStatus | undefined,
  hasVariant: boolean,
): readonly ProblemSummary[] => {
  const variant = useVariantQuery(ref);
  return hasVariant && variant.isPending
    ? []
    : variantProblems(status?.problems ?? [], variant.data);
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
  const problems = useWorkspaceProblems(
    contestRef,
    statusQuery.data,
    session?.variant !== undefined,
  );

  useWorkspaceRunPolling(contestRef, allRunsQuery.data, openRunId);

  const isDeferred = hasDeferredDiscovery(session);
  const problem = useProblemWorkspaceData({
    canResumeWhileRunsLoad: isDeferred,
    contestRef,
    rawProblemId,
    problems,
    runs: allRunsQuery.isPending ? undefined : (allRunsQuery.data ?? []),
    status: statusQuery.data,
    userId: user?.id,
  });
  const problemRunsQuery = useMemo<UseQueryResult<readonly RunSummary[]>>(() => {
    const activeId = problem.activeProblemId;
    if (activeId === undefined || allRunsQuery.data === undefined) {
      return {
        ...allRunsQuery,
        data: undefined,
      } as UseQueryResult<readonly RunSummary[]>;
    }
    return {
      ...allRunsQuery,
      data: allRunsQuery.data.filter((run) => run.problemId === activeId),
    };
  }, [allRunsQuery, problem.activeProblemId]);

  const sidebar = useSidebarResults({
    ref: contestRef,
    status: statusQuery.data,
    problems,
    allRuns: allRunsQuery,
    problemRuns: problemRunsQuery.data,
    active: problem.problemQuery.data,
    activeProblemId: problem.activeProblemId,
    isWaiting: problem.problemQuery.isPending || problem.statementQuery.isPending,
  });

  const hasDeadlines = session?.deadlines !== undefined;
  const adjustedNow = useNow(hasDeadlines, 1000) + (statusQuery.data?.clockOffsetMs ?? 0);

  return {
    ...problem,
    isDeferred,
    adjustedNow,
    sidebar,
    allRunsQuery,
    deadlinesQuery,
    hasDeadlines,
    problemRunsQuery,
    statusQuery,
    user,
  };
};
