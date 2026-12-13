import { type JSX, type ReactNode, useEffect } from "react";

import type { ContestRef, ProblemId } from "@better-judge/contract";

import type {
  WorkspaceEditorSlotProps,
  WorkspaceLocalRunSlotProps,
} from "./workspace-editor-pane.tsx";

import { useContestApp, useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { StatementSkeleton } from "../../kit/feedback/skeletons.tsx";
import { contestHref } from "../../router/paths.ts";
import { NotFoundView } from "../not-found/not-found-view.tsx";
import { formatProblemLabel } from "../parts/format.ts";
import { PageQueryError } from "../parts/page-query-error.tsx";
import { buildQueryHref } from "../parts/route-params.ts";
import { ContestSessionGate } from "../parts/session-guard.tsx";
import { useContestRoute } from "../parts/use-contest-route.ts";
import { useIsWideViewport, useWorkspaceModel } from "./use-workspace-state.ts";
import { useWorkspaceEditorColumn } from "./workspace-columns.tsx";
import { useWorkspaceEntry } from "./workspace-entry.ts";
import { WorkspaceDesktopLayout, WorkspaceMobileLayout } from "./workspace-layout.tsx";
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

const useProblemDocumentTitle = (
  summary: WorkspaceModel["activeProblemSummary"],
  isNotFound: boolean,
): void => {
  useEffect(() => {
    if (isNotFound) {
      document.title = "Задача не найдена · Better Judge";
      return;
    }
    const title = summary === undefined ? "Задачи" : formatProblemLabel(summary, summary.id);
    document.title = `${title} · Better Judge`;
  }, [isNotFound, summary]);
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
  const shared = {
    bottomCard,
    editorCard,
    onPickProblem: handlePickProblem,
    problems: model.problems,
    ...(model.activeProblemId !== undefined && { activeProblemId: model.activeProblemId }),
  };

  return isWide ? (
    <WorkspaceDesktopLayout
      {...shared}
      renderStatement={(width) => (
        <WorkspaceStatement contestRef={contestRef} model={model} tabs={tabs} width={width} />
      )}
      sidebar={model.sidebar}
    />
  ) : (
    <WorkspaceMobileLayout
      {...shared}
      results={model.sidebar.results}
      statementPane={<WorkspaceStatement contestRef={contestRef} model={model} tabs={tabs} />}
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

const WorkspaceContent = ({
  contestId,
  contestRef,
  rawProblemId,
  renderEditor,
  renderLocalRun,
}: WorkspaceContentProps): JSX.Element => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const tabs = useWorkspaceTabState();
  const model = useWorkspaceModel(contestRef, rawProblemId, tabs.openRunId);
  const isWide = useIsWideViewport();
  useWorkspaceEntry({
    ref: contestRef,
    userId: model.user?.id,
    activeProblemId: model.activeProblemId,
    rawProblemId,
  });

  const isNotFound =
    rawProblemId !== undefined &&
    model.statusQuery.isSuccess &&
    model.activeProblemSummary === undefined;
  useProblemDocumentTitle(model.activeProblemSummary, isNotFound);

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
    tabs.updateTabUrl("subs", null);
  };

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

  if (model.statusQuery.isError) {
    return (
      <PageQueryError
        error={model.statusQuery.error}
        onRetry={() => {
          void model.statusQuery.refetch();
        }}
        operation={`Не удалось загрузить данные контеста №${contestId}`}
      />
    );
  }
  if (isNotFound) {
    return (
      <NotFoundView
        actionLabel="К задачам контеста"
        actionTo={contestHref.problem(router.basePath, contestId)}
        title="Задача не найдена"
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
  const { parsedRoute, contestId, contestRef } = useContestRoute(contestIdProp);
  if (contestId === undefined || contestRef === undefined) {
    return <NotFoundView title="Контест не найден" />;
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
