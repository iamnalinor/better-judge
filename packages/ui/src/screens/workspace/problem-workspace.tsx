import type { JSX, ReactNode } from "react";

import type { ContestRef, ProblemId } from "@better-judge/contract";

import type {
  WorkspaceEditorSlotProps,
  WorkspaceLocalRunSlotProps,
} from "./workspace-editor-pane.tsx";

import {
  useContestApp,
  useDocumentTitle,
  useRouterAdapter,
} from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { type Messages, useMessages } from "../../i18n/messages.ts";
import { StatementSkeleton } from "../../kit/feedback/skeletons.tsx";
import { contestHref } from "../../router/paths.ts";
import { NotFoundView } from "../not-found/not-found-view.tsx";
import { formatProblemLabel } from "../parts/format.ts";
import { PageQueryError } from "../parts/page-query-error.tsx";
import { buildQueryHref } from "../parts/route-params.ts";
import { ContestSessionGate } from "../parts/session-guard.tsx";
import { useContestRoute } from "../parts/use-contest-route.ts";
import { useRetainedFailure } from "../parts/use-retained-failure.ts";
import { useIsWideViewport, useWorkspaceModel } from "./use-workspace-state.ts";
import { useWorkspaceEditorColumn } from "./workspace-columns.tsx";
import { useWorkspaceEntry } from "./workspace-entry.ts";
import { WorkspacePanes } from "./workspace-layout.tsx";
import { useWorkspaceTabState } from "./workspace-route.ts";
import { WorkspaceStatement } from "./workspace-statement.tsx";

export type {
  WorkspaceEditorSlotProps,
  WorkspaceLocalRunSlotProps,
} from "./workspace-editor-pane.tsx";

export type ProblemWorkspaceProps = {
  readonly contestId?: string;
  readonly problemId?: string;
  readonly sessionFallback?: ReactNode;
  readonly renderEditor?: (props: WorkspaceEditorSlotProps) => ReactNode;
  readonly renderLocalRun?: (props: WorkspaceLocalRunSlotProps) => ReactNode;
};

type WorkspaceModel = ReturnType<typeof useWorkspaceModel>;

const resolveProblemTitle = (
  m: Messages,
  summary: WorkspaceModel["activeProblemSummary"],
  isNotFound: boolean,
): string => {
  if (isNotFound) {
    return m.problemNotFound;
  }
  return summary === undefined ? m.problems : formatProblemLabel(summary, summary.id);
};

const useIsProblemMissing = (
  model: WorkspaceModel,
  rawProblemId: string | undefined,
  m: Messages,
): boolean => {
  const { activeProblemSummary: summary, statusQuery } = model;
  const isNotFound = rawProblemId !== undefined && statusQuery.isSuccess && summary === undefined;
  useDocumentTitle(resolveProblemTitle(m, summary, isNotFound));
  return isNotFound;
};

const WorkspaceLayout = ({
  bottomCard,
  contestRef,
  editorCard,
  isWide,
  model,
  tabs,
}: {
  readonly bottomCard: ReactNode;
  readonly contestRef: ContestRef;
  readonly editorCard: ReactNode;
  readonly isWide: boolean;
  readonly model: WorkspaceModel;
  readonly tabs: ReturnType<typeof useWorkspaceTabState>;
}): JSX.Element => {
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const handlePickProblem = (id: ProblemId): void => {
    const href = contestHref.problem(router.basePath, contestRef.contestId, id);
    const params =
      tabs.leftTab === "subs" ? new URLSearchParams({ tab: "runs" }) : new URLSearchParams();
    void navigate(buildQueryHref(href, params));
  };
  return (
    <WorkspacePanes
      bottomCard={bottomCard}
      editorCard={editorCard}
      isWide={isWide}
      onPickProblem={handlePickProblem}
      problems={model.problems}
      renderStatement={(width) => (
        <WorkspaceStatement
          contestRef={contestRef}
          model={model}
          tabs={tabs}
          {...(width !== undefined && { width })}
        />
      )}
      sidebar={model.sidebar}
      {...(model.activeProblemId !== undefined && { activeProblemId: model.activeProblemId })}
    />
  );
};

type WorkspaceContentProps = Pick<ProblemWorkspaceProps, "renderEditor" | "renderLocalRun"> & {
  readonly contestId: string;
  readonly contestRef: ContestRef;
  readonly rawProblemId: string | undefined;
};

/** Phones stack the panes: bring the submissions list into view after sending. */
const revealStatement = (isWide: boolean): void => {
  if (!isWide) {
    document
      .querySelector("[data-bj-statement]")
      ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
};

const useCheckRuns = (
  contestRef: ContestRef,
  model: WorkspaceModel,
  tabs: ReturnType<typeof useWorkspaceTabState>,
): (() => void) => {
  const app = useContestApp();
  return () => {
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
    tabs.updateTabUrl("subs", null);
  };
};

const WorkspaceContent = ({
  contestId,
  contestRef,
  rawProblemId,
  renderEditor,
  renderLocalRun,
}: WorkspaceContentProps): JSX.Element => {
  const router = useRouterAdapter();
  const tabs = useWorkspaceTabState();
  const model = useWorkspaceModel(contestRef, rawProblemId, tabs.openRunId);
  const isWide = useIsWideViewport();
  const statusFailure = useRetainedFailure(model.statusQuery, contestId);
  useWorkspaceEntry({
    ref: contestRef,
    userId: model.user?.id,
    activeProblemId: model.activeProblemId,
    rawProblemId,
  });

  const m = useMessages();
  const isNotFound = useIsProblemMissing(model, rawProblemId, m);

  const handleCheckRuns = useCheckRuns(contestRef, model, tabs);

  const { bottomCard, editorCard } = useWorkspaceEditorColumn({
    contestRef,
    isWide,
    model,
    onAfterSubmit: (newRunId) => {
      tabs.updateTabUrl("subs", newRunId);
      revealStatement(isWide);
    },
    onCheckRuns: handleCheckRuns,
    renderEditor,
    renderLocalRun,
  });

  if (statusFailure !== undefined && model.statusQuery.data === undefined) {
    return (
      <PageQueryError
        error={statusFailure.error}
        isRetrying={model.statusQuery.isFetching}
        onRetry={async () => await model.statusQuery.refetch()}
      />
    );
  }
  if (isNotFound) {
    return (
      <NotFoundView
        actionLabel={m.toContestProblems}
        actionTo={contestHref.problem(router.basePath, contestId)}
        title={m.problemNotFound}
      />
    );
  }

  return (
    <WorkspaceLayout
      bottomCard={bottomCard}
      contestRef={contestRef}
      editorCard={editorCard}
      isWide={isWide}
      model={model}
      tabs={tabs}
    />
  );
};

/** Main contest problem workspace: problem list, statement/submissions pane, editor slot, and local-run slot. */
export const ProblemWorkspace = ({
  contestId: contestIdProp,
  problemId: problemIdProp,
  sessionFallback,
  renderEditor,
  renderLocalRun,
}: ProblemWorkspaceProps): JSX.Element => {
  const m = useMessages();
  const { parsedRoute, contestId, contestRef } = useContestRoute(contestIdProp);
  if (contestId === undefined || contestRef === undefined) {
    return <NotFoundView title={m.noContest} />;
  }

  const rawProblemId = problemIdProp ?? parsedRoute.problemId;
  return (
    <ContestSessionGate contestRef={contestRef} fallback={sessionFallback ?? <StatementSkeleton />}>
      <WorkspaceContent
        contestId={contestId}
        contestRef={contestRef}
        rawProblemId={rawProblemId}
        {...(renderEditor !== undefined && { renderEditor })}
        {...(renderLocalRun !== undefined && { renderLocalRun })}
      />
    </ContestSessionGate>
  );
};
