import type { UseQueryResult } from "@tanstack/react-query";

import { type RefObject, useMemo, useRef } from "react";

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

import type { WorkspaceRunControls } from "../../local-run/workspace-run-tabs.tsx";

import { useContestApp, useSession, useSessionUser } from "../../app/contest-app-provider.tsx";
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
  type ProblemDraft,
  starterTemplate,
  useProblemDraft,
  type WorkspaceDraftState,
} from "./drafts.ts";
import { resolveUploadLanguage } from "./language-detect.ts";
import { useFileUpload, useSettledUpload } from "./use-file-upload.ts";
import { type SidebarResults, useSidebarResults } from "./use-sidebar-results.ts";
import { entryProblem } from "./workspace-entry.ts";
import { useIsMediaMatch } from "./workspace-viewport.ts";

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
  readonly isReadingFile: boolean;
  readonly controlsRef: RefObject<null | WorkspaceRunControls>;
  readonly selectedLangId: LanguageId | undefined;
  readonly selectedLanguage: Language | undefined;
  readonly setCode: (code: string) => void;
  readonly setLanguageId: (id: LanguageId) => void;
  readonly uploadFile: (file: File) => void;
  readonly statementQuery: UseQueryResult<Statement>;
  readonly statusQuery: UseQueryResult<ContestStatus>;
  readonly user: undefined | UserIdentity;
};

export const useIsWideViewport = (): boolean => useIsMediaMatch("(min-width: 1024px)", true);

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
  draft: null | ProblemDraft,
) => {
  const { languageId: draftLanguage, uploadedFamily, code }: Partial<ProblemDraft> = draft ?? {};
  const availableLanguages = useMemo(
    () => filterAllowedLanguages(languages ?? [], allowed ?? []),
    [allowed, languages],
  );
  const draftedLanguage =
    availableLanguages.find((item) => item.id === draftLanguage) ?? availableLanguages[0];
  // Resolved while rendering, so the default language is never on screen or submitted for the file.
  const uploadMatch =
    uploadedFamily !== undefined && availableLanguages.length > 0
      ? resolveUploadLanguage(availableLanguages, draftedLanguage, uploadedFamily)
      : undefined;
  const selectedLanguage =
    uploadMatch?.kind === "switched" ? uploadMatch.language : draftedLanguage;

  return {
    availableLanguages,
    draftedLanguage,
    code: code ?? starterTemplate(selectedLanguage),
    selectedLangId: selectedLanguage?.id,
    selectedLanguage,
    uploadMatch,
  };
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
  const { draft, replaceWithUpload, setCode, setLanguageId, settleUpload } = useProblemDraft(
    contestRef,
    draftKey,
  );

  const { code, draftedLanguage, uploadMatch, ...languages } = useWorkspaceLanguages(
    status?.languages,
    problemQuery.data?.languages,
    draft,
  );
  const { toasts } = useContestApp();
  const controlsRef = useRef<WorkspaceRunControls>(null);
  const upload = useFileUpload({
    stopRun: () => controlsRef.current?.stop() ?? false,
    availableLanguages: languages.availableLanguages,
    draftKey,
    onApplyUpload: replaceWithUpload,
    selectedLanguage: draftedLanguage,
  });
  useSettledUpload({
    draftKey,
    // Wait for the new file before committing or announcing the previous file's language.
    match: upload.isReading ? undefined : uploadMatch,
    onSettle: settleUpload,
    selectedLanguage: languages.selectedLanguage,
    uploadedFamily: draft.uploadedFamily,
  });

  return {
    activeProblemId,
    activeProblemSummary,
    ...languages,
    draft: { ...draft, code, key: draftKey },
    draftKey,
    controlsRef,
    isReadingFile: upload.isReading,
    problemQuery,
    problems,
    setCode: (nextCode: string) => {
      upload.cancelRead();
      setCode(nextCode);
    },
    setLanguageId: (id: LanguageId) => {
      upload.markManualLanguage();
      const template = starterTemplate(languages.availableLanguages.find((item) => item.id === id));
      if (id !== languages.selectedLangId && controlsRef.current?.stop() === true) {
        toasts.push({ title: "Запуск остановлен" });
      }
      setLanguageId(id, template);
    },
    statementQuery,
    uploadFile: upload.selectFile,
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
    if (allRunsQuery.data === undefined) {
      return allRunsQuery;
    }
    const activeId = problem.activeProblemId;
    return {
      ...allRunsQuery,
      data:
        activeId === undefined ? [] : allRunsQuery.data.filter((run) => run.problemId === activeId),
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
  const adjustedNow = useNow(hasDeadlines, 60_000) + (statusQuery.data?.clockOffsetMs ?? 0);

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
