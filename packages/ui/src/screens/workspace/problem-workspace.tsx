import { type JSX, type ReactNode, useEffect } from "react";

import type { ContestRef, ProblemId } from "@better-judge/contract";

import { useContestApp, useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { Button } from "../../kit/primitives/button.tsx";
import { contestHref } from "../../router/paths.ts";
import { NotFoundView } from "../not-found/not-found-view.tsx";
import { describeUiError } from "../parts/error-view.ts";
import { buildQueryHref, parseContestRoute } from "../parts/route-params.ts";
import { useHasSession } from "../parts/session-guard.tsx";
import { useContestRef } from "../parts/session-queries.ts";
import { formatBlockingDeadlineNotice } from "./deadline-helpers.tsx";
import {
  latestRunByProblem,
  useIsWideViewport,
  useSubmitAction,
  useWorkspaceModel,
  useWorkspaceTabState,
} from "./use-workspace-state.ts";
import {
  WorkspaceBottomCard,
  WorkspaceEditorCard,
  type WorkspaceEditorSlotProps,
  type WorkspaceLocalRunSlotProps,
} from "./workspace-editor-pane.tsx";
import { WorkspaceDesktopLayout, WorkspaceMobileLayout } from "./workspace-layout.tsx";
import { WorkspaceStatementPane } from "./workspace-statement-pane.tsx";

export type {
  WorkspaceEditorSlotProps,
  WorkspaceLocalRunSlotProps,
} from "./workspace-editor-pane.tsx";

export type ProblemWorkspaceProps = {
  readonly contestId?: string;
  readonly problemId?: string;
  readonly renderEditor?: (props: WorkspaceEditorSlotProps) => ReactNode;
  readonly renderLocalRun?: (props: WorkspaceLocalRunSlotProps) => ReactNode;
};

type WorkspaceModel = ReturnType<typeof useWorkspaceModel>;

const useProblemDocumentTitle = (summary: WorkspaceModel["activeProblemSummary"]): void => {
  useEffect(() => {
    if (summary === undefined) {
      return;
    }
    const label =
      summary.title === undefined ? summary.shortName : `${summary.shortName}. ${summary.title}`;
    document.title = `${label} · Better Judge`;
  }, [summary]);
};

const useWorkspaceEditorColumn = ({
  contestRef,
  isWide,
  model,
  onAfterSubmit,
  onCheckRuns,
  renderEditor,
  renderLocalRun,
}: {
  readonly contestRef: ContestRef;
  readonly isWide: boolean;
  readonly model: WorkspaceModel;
  readonly onAfterSubmit: (
    runId: Parameters<Parameters<typeof useSubmitAction>[0]["onSubmitted"]>[0],
  ) => void;
  readonly onCheckRuns: () => void;
  readonly renderEditor?: (props: WorkspaceEditorSlotProps) => ReactNode;
  readonly renderLocalRun?: (props: WorkspaceLocalRunSlotProps) => ReactNode;
}): { readonly editorCard: ReactNode; readonly bottomCard: ReactNode } => {
  const {
    activeProblemId,
    adjustedNow,
    availableLanguages,
    draft,
    draftKey,
    hasDeadlines,
    selectedLangId,
    selectedLanguage,
  } = model;
  const { isJustSent, mutation: submitMutation } = useSubmitAction({
    contestRef,
    onSubmitted: onAfterSubmit,
    ...(activeProblemId !== undefined && { activeProblemId }),
    ...(model.user !== undefined && { userId: model.user.id }),
  });

  if (activeProblemId === undefined) {
    return { editorCard: null, bottomCard: null };
  }

  const problemDetails = model.problemQuery.data;
  const isSubmittable = problemDetails?.submittable ?? false;
  const deadlineNotes = hasDeadlines ? (model.deadlinesQuery.data ?? []) : [];
  const blockingNotice = hasDeadlines
    ? formatBlockingDeadlineNotice(deadlineNotes, activeProblemId, adjustedNow)
    : null;
  const canSubmit =
    selectedLangId !== undefined &&
    isSubmittable &&
    draft.code.trim().length > 0 &&
    !submitMutation.isPending;

  const editorCard = (
    <WorkspaceEditorCard
      blockingNotice={blockingNotice}
      canSubmit={canSubmit}
      code={draft.code}
      draftKey={draftKey}
      embedded={!isWide}
      justSent={isJustSent}
      languages={availableLanguages}
      onCheckRuns={() => {
        submitMutation.reset();
        onCheckRuns();
      }}
      onCodeChange={model.setCode}
      onDismissSubmitError={submitMutation.reset}
      onSelectLang={model.setLanguageId}
      onSubmit={() => {
        if (canSubmit) {
          submitMutation.mutate({
            problemId: activeProblemId,
            languageId: selectedLangId,
            source: draft.code,
          });
        }
      }}
      sending={submitMutation.isPending}
      submitError={submitMutation.isError ? submitMutation.error : null}
      submittable={isSubmittable}
      {...(selectedLangId !== undefined && { selectedLangId })}
      {...(renderEditor !== undefined && { renderEditor })}
    />
  );

  const bottomCard = (
    <WorkspaceBottomCard
      slotProps={{
        code: draft.code,
        samples: model.statementQuery.data?.samples ?? problemDetails?.samples ?? [],
        limits: problemDetails?.limits ?? {},
        problemId: activeProblemId,
        ...(selectedLanguage !== undefined && { language: selectedLanguage }),
      }}
      {...(renderLocalRun !== undefined && { renderLocalRun })}
    />
  );

  return { editorCard, bottomCard };
};

const buildStatementPane = (options: {
  readonly app: ReturnType<typeof useContestApp>;
  readonly contestRef: ContestRef;
  readonly model: WorkspaceModel;
  readonly leftTab: "desc" | "subs";
  readonly openRunId: ReturnType<typeof useWorkspaceTabState>["openRunId"];
  readonly updateTabUrl: ReturnType<typeof useWorkspaceTabState>["updateTabUrl"];
  readonly width?: number;
}): JSX.Element => {
  const { app, contestRef, leftTab, model, openRunId, updateTabUrl, width } = options;
  const phase = model.statusQuery.data?.phase;
  const problemDetails = model.problemQuery.data;
  const statement = model.statementQuery.data;
  const summary = model.activeProblemSummary;

  return (
    <WorkspaceStatementPane
      adjustedNow={model.adjustedNow}
      contestRef={contestRef}
      deadlineNotes={model.hasDeadlines ? (model.deadlinesQuery.data ?? []) : []}
      editorCode={model.draft.code}
      hasDeadlines={model.hasDeadlines}
      isStatementPending={model.statementQuery.isPending || model.problemQuery.isPending}
      languages={model.statusQuery.data?.languages ?? []}
      leftTab={leftTab}
      loadAttachment={async (file, signal) => {
        const currentProblemId = model.activeProblemId;
        if (currentProblemId === undefined) {
          throw new Error("Cannot load attachment without an active problem");
        }
        return await app.runWithSession(
          contestRef,
          async (active, sig) => await active.attachment(currentProblemId, file, sig),
          { retryOnSessionExpired: true, ...(signal !== undefined && { signal }) },
        );
      }}
      onChangeLeftTab={(tab) => {
        updateTabUrl(tab, null, true);
      }}
      onRetryStatement={() => {
        void model.statementQuery.refetch();
      }}
      onSelectRun={(id) => {
        updateTabUrl("subs", id);
      }}
      openRunId={openRunId}
      problemRuns={model.problemRunsQuery.data ?? []}
      statementError={model.statementQuery.isError ? model.statementQuery.error : null}
      {...(phase !== undefined && { phase })}
      {...(problemDetails !== undefined && { problemDetails })}
      {...(summary !== undefined && { problemSummary: summary })}
      {...(statement !== undefined && { statement })}
      {...(width !== undefined && { width })}
    />
  );
};

const WorkspaceContent = ({
  contestId,
  contestRef,
  rawProblemId,
  renderEditor,
  renderLocalRun,
}: {
  readonly contestId: string;
  readonly contestRef: ContestRef;
  readonly rawProblemId?: string;
  readonly renderEditor?: (props: WorkspaceEditorSlotProps) => ReactNode;
  readonly renderLocalRun?: (props: WorkspaceLocalRunSlotProps) => ReactNode;
}): JSX.Element => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const model = useWorkspaceModel(contestRef, rawProblemId);
  const { leftTab, openRunId, updateTabUrl } = useWorkspaceTabState();
  const isWide = useIsWideViewport();

  useProblemDocumentTitle(model.activeProblemSummary);

  const handleCheckRuns = (): void => {
    if (model.user !== undefined) {
      void app.queryClient.invalidateQueries({
        queryKey: contestQueryKeys.runs(contestRef, model.user.id),
      });
      if (model.activeProblemId !== undefined) {
        void app.queryClient.invalidateQueries({
          queryKey: contestQueryKeys.runs(contestRef, model.user.id, model.activeProblemId),
        });
      }
    }
    updateTabUrl("subs", null);
  };

  const { bottomCard, editorCard } = useWorkspaceEditorColumn({
    contestRef,
    isWide,
    model,
    onAfterSubmit: (newRunId) => {
      updateTabUrl("subs", newRunId);
    },
    onCheckRuns: handleCheckRuns,
    ...(renderEditor !== undefined && { renderEditor }),
    ...(renderLocalRun !== undefined && { renderLocalRun }),
  });

  if (model.statusQuery.isError) {
    const copy = describeUiError(model.statusQuery.error);
    return (
      <main className={`${LAYOUT_PAGE} pt-8 pb-24`}>
        <ErrorPanel
          actions={
            <Button
              onClick={() => {
                void model.statusQuery.refetch();
              }}
              variant="primary"
            >
              Повторить
            </Button>
          }
          description={copy.description}
          summary={copy.summary}
          title={copy.title}
        />
      </main>
    );
  }
  if (
    rawProblemId !== undefined &&
    model.statusQuery.isSuccess &&
    model.activeProblemSummary === undefined
  ) {
    return (
      <NotFoundView
        actionLabel="К посылкам контеста"
        actionTo={contestHref.runs(router.basePath, contestId)}
        title="Задача не найдена"
      />
    );
  }

  const latestByProblem = latestRunByProblem(model.allRunsQuery.data ?? []);
  const handlePickProblem = (id: ProblemId): void => {
    const href = contestHref.problem(router.basePath, contestId, id);
    const params =
      leftTab === "subs" ? new URLSearchParams({ tab: "runs" }) : new URLSearchParams();
    void navigate(buildQueryHref(href, params));
  };

  return isWide ? (
    <WorkspaceDesktopLayout
      bottomCard={bottomCard}
      editorCard={editorCard}
      latestByProblem={latestByProblem}
      onPickProblem={handlePickProblem}
      problems={model.problems}
      renderStatement={(width) =>
        buildStatementPane({ app, contestRef, leftTab, model, openRunId, updateTabUrl, width })
      }
      {...(model.activeProblemId !== undefined && { activeProblemId: model.activeProblemId })}
    />
  ) : (
    <WorkspaceMobileLayout
      bottomCard={bottomCard}
      editorCard={editorCard}
      latestByProblem={latestByProblem}
      onPickProblem={handlePickProblem}
      problems={model.problems}
      statementPane={buildStatementPane({
        app,
        contestRef,
        leftTab,
        model,
        openRunId,
        updateTabUrl,
      })}
      {...(model.activeProblemId !== undefined && { activeProblemId: model.activeProblemId })}
    />
  );
};

/** Main contest problem workspace: problem list, statement/submissions pane, editor slot, and local-run slot. */
export const ProblemWorkspace = ({
  contestId: contestIdProp,
  problemId: problemIdProp,
  renderEditor,
  renderLocalRun,
}: ProblemWorkspaceProps): JSX.Element | null => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const parsedRoute = parseContestRoute(router.useLocation().pathname, router.basePath);
  const contestId = contestIdProp ?? parsedRoute.contestId ?? app.defaultContestId;
  const rawProblemId = problemIdProp ?? parsedRoute.problemId;
  const contestRef = useContestRef(contestId);
  const hasSession = useHasSession(contestRef);

  if (contestId === undefined || contestRef === undefined) {
    return <NotFoundView title="Контест не найден" />;
  }
  return hasSession ? (
    <WorkspaceContent
      contestId={contestId}
      contestRef={contestRef}
      {...(rawProblemId !== undefined && { rawProblemId })}
      {...(renderEditor !== undefined && { renderEditor })}
      {...(renderLocalRun !== undefined && { renderLocalRun })}
    />
  ) : null;
};
