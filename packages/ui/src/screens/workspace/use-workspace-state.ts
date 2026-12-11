import type { UseQueryResult } from "@tanstack/react-query";

import { useEffect, useMemo, useState } from "react";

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
  type UserIdentity,
} from "@better-judge/contract";

import { useSession, useSessionUser } from "../../app/contest-app-provider.tsx";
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
import {
  buildDraftKey,
  isStarterTemplate,
  starterTemplate,
  useProblemDraft,
  type WorkspaceDraftState,
} from "./drafts.ts";
import { entryProblem } from "./workspace-entry.ts";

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
  readonly setLanguageId: (id: LanguageId, code?: string) => void;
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
  contestRef,
  rawProblemId,
  runs,
  status,
  userId,
}: {
  readonly contestRef: ContestRef;
  readonly rawProblemId: string | undefined;
  readonly runs: readonly RunSummary[] | undefined;
  readonly status: ContestStatus | undefined;
  readonly userId: string | undefined;
}) => {
  const problems = status?.problems ?? [];
  const activeProblemSummary =
    rawProblemId === undefined
      ? entryProblem({ ref: contestRef, userId, problems, runs })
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
      setLanguageId(
        id,
        uploadedSource ??
          (isStarterTemplate(code) || draft.code === undefined ? starterTemplate(language) : code),
      );
    },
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
    runs: allRunsQuery.isPending ? undefined : (allRunsQuery.data ?? []),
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
