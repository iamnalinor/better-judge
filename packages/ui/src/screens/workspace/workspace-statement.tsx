import { type JSX, useCallback } from "react";

import type { ContestRef } from "@better-judge/contract";

import type { WorkspaceModel } from "./use-workspace-state.ts";
import type { WorkspaceTabState } from "./workspace-route.ts";

import { useContestApp } from "../../app/contest-app-provider.tsx";
import { PageQueryError } from "../parts/page-query-error.tsx";
import { useRetainedFailure } from "../parts/use-retained-failure.ts";
import { WorkspaceStatementPane } from "./workspace-statement-pane.tsx";

/** A retry keeps its error panel with a busy button instead of a skeleton, as on other screens. */
const usePaneFailures = ({
  activeProblemId,
  problemQuery,
  problemRunsQuery,
  statementQuery,
}: WorkspaceModel) => {
  const statement = useRetainedFailure(statementQuery, activeProblemId);
  const problem = useRetainedFailure(problemQuery, activeProblemId);
  const runs = useRetainedFailure(problemRunsQuery, activeProblemId);
  return {
    isStatementPending: statementQuery.isPending && statement === undefined,
    statementError: statement?.error ?? null,
    problemError: (problem?.error as Error | undefined) ?? null,
    areRunsPending: problemRunsQuery.isPending && runs === undefined,
    runsError:
      runs === undefined
        ? undefined
        : { error: runs.error, retry: async () => await problemRunsQuery.refetch() },
  };
};

export const WorkspaceStatement = ({
  contestRef,
  model,
  tabs,
  width,
}: {
  readonly contestRef: ContestRef;
  readonly model: WorkspaceModel;
  readonly tabs: WorkspaceTabState;
  readonly width?: number;
}): JSX.Element => {
  const app = useContestApp();
  const { activeProblemId, problemRunsQuery, statusQuery } = model;
  const failures = usePaneFailures(model);
  const loadAttachment = useCallback(
    async (file: string, signal?: AbortSignal): Promise<Blob> => {
      if (activeProblemId === undefined) {
        throw new Error("Cannot load attachment without an active problem");
      }
      return await app.runWithSession(
        contestRef,
        async (active, sig) => await active.attachment(activeProblemId, file, sig),
        { retryOnSessionExpired: true, ...(signal !== undefined && { signal }) },
      );
    },
    [activeProblemId, app, contestRef],
  );

  return (
    <WorkspaceStatementPane
      adjustedNow={model.adjustedNow}
      areRunsPending={failures.areRunsPending}
      clockOffsetMs={statusQuery.data?.clockOffsetMs}
      contestRef={contestRef}
      deadlineNotes={model.hasDeadlines ? (model.deadlinesQuery.data ?? []) : []}
      editorCode={model.draft.code}
      hasDeadlines={model.hasDeadlines}
      isStatementPending={failures.isStatementPending}
      languages={statusQuery.data?.languages ?? []}
      leftTab={tabs.leftTab}
      loadAttachment={loadAttachment}
      onChangeLeftTab={(tab) => {
        tabs.updateTabUrl(tab, null, true);
      }}
      onRetryProblem={async () => await model.problemQuery.refetch()}
      onRetryStatement={async () => await model.statementQuery.refetch()}
      onSelectRun={(id) => {
        tabs.updateTabUrl("subs", id);
      }}
      openRunId={tabs.openRunId}
      phase={statusQuery.data?.phase}
      problemDetails={model.problemQuery.data}
      problemError={failures.problemError}
      problemRuns={problemRunsQuery.data ?? []}
      problemSummary={model.activeProblemSummary}
      runsError={failures.runsError}
      statusFailure={
        statusQuery.isError &&
        statusQuery.data !== undefined && (
          <div className="max-h-[40dvh] overflow-auto">
            <PageQueryError
              as="div"
              error={statusQuery.error}
              isRetrying={statusQuery.isFetching}
              onRetry={async () => await statusQuery.refetch()}
            />
          </div>
        )
      }
      statement={model.statementQuery.data}
      statementError={failures.statementError}
      width={width}
    />
  );
};
