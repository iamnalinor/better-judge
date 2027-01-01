import { type JSX, type ReactNode, useId } from "react";

import type {
  ContestRef,
  ContestStatus,
  DeadlineNote,
  Language,
  ProblemDetails,
  ProblemSummary,
  RunId,
  RunSummary,
  Statement,
} from "@better-judge/contract";

import type { AttachmentLoader } from "./statement/statement-attachments.ts";

import { type Messages, useMessages } from "../../i18n/messages.ts";
import { ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { StatementSkeleton } from "../../kit/feedback/skeletons.tsx";
import { RetryButton } from "../../kit/primitives/button.tsx";
import { Tabs } from "../../kit/primitives/tabs.tsx";
import { describePageError, errorPanelSummary } from "../parts/error-view.ts";
import { formatMemoryBytes, formatTimeMs, nonBreakingHyphen } from "../parts/format.ts";
import { AskButton } from "../questions/ask-button.tsx";
import { DeadlineStrip } from "./deadline-helpers.tsx";
import { StatementBody } from "./statement/statement-body.tsx";
import { SubmissionsPanel, SubmissionsPanelSkeleton } from "./submissions-panel.tsx";

const phaseLabels = (
  m: Messages,
): Readonly<Record<NonNullable<ContestStatus["phase"]>, string>> => ({
  notStarted: m.notStarted,
  running: m.active,
  frozen: m.frozen,
  finished: m.contestEnded,
});

export type WorkspaceStatementPaneProps = {
  readonly contestRef: ContestRef;
  readonly problemSummary?: ProblemSummary | undefined;
  readonly problemDetails?: ProblemDetails | undefined;
  readonly statement?: Statement | undefined;
  readonly isStatementPending: boolean;
  readonly statusFailure?: ReactNode;
  readonly problemError: Error | null;
  readonly onRetryProblem: () => unknown;
  readonly statementError: unknown;
  readonly onRetryStatement: () => unknown;
  readonly loadAttachment: AttachmentLoader;
  readonly phase?: ContestStatus["phase"];
  readonly hasDeadlines: boolean;
  readonly deadlineNotes: readonly DeadlineNote[];
  readonly adjustedNow: number;
  readonly clockOffsetMs?: number | undefined;
  readonly leftTab: "desc" | "subs";
  readonly onChangeLeftTab: (tab: "desc" | "subs") => void;
  readonly problemRuns: readonly RunSummary[];
  readonly areRunsPending: boolean;
  readonly runsError: undefined | { readonly error: unknown; readonly retry: () => unknown };
  readonly openRunId: null | RunId;
  readonly onSelectRun: (id: null | RunId) => void;
  readonly languages: readonly Language[];
  readonly editorCode: string;
  readonly width?: number | undefined;
};

const ProblemMetaRow = ({
  phase,
  problemDetails,
}: {
  readonly phase?: ContestStatus["phase"];
  readonly problemDetails?: ProblemDetails | undefined;
}): JSX.Element => {
  const m = useMessages();
  const phaseText = phase === undefined || phase === "running" ? undefined : phaseLabels(m)[phase];
  const timeMs = problemDetails?.limits.timeMs;
  const memoryBytes = problemDetails?.limits.memoryBytes;
  return (
    <div className="-mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-footnote text-muted">
      {timeMs !== undefined && (
        <span>
          {m.time} <span className="text-ink">{formatTimeMs(timeMs, m)}</span>
        </span>
      )}
      {memoryBytes !== undefined && (
        <span>
          {m.memory} <span className="text-ink">{formatMemoryBytes(memoryBytes, m)}</span>
        </span>
      )}
      {phaseText !== undefined && <span className="text-ink">{phaseText}</span>}
    </div>
  );
};

const PaneQueryError = ({
  context,
  error,
  onRetry,
  resource,
}: {
  readonly context: string;
  readonly error: unknown;
  readonly onRetry: () => unknown;
  readonly resource?: "problem";
}): JSX.Element => {
  const m = useMessages();
  const copy = describePageError(error, { resource, m });
  return (
    <div className="p-4">
      <ErrorPanel
        actions={
          <RetryButton
            onClick={onRetry}
            size="sm"
            {...(copy.retryAt !== undefined && { retryAt: copy.retryAt })}
          />
        }
        compact
        description={copy.description}
        summary={errorPanelSummary(copy)}
        title={copy.kind === "timeout" || copy.kind === "forbidden" ? copy.title : context}
      />
    </div>
  );
};

const ProblemHeading = ({
  summary,
}: {
  readonly summary: ProblemSummary | undefined;
}): JSX.Element | null => {
  if (summary === undefined) {
    return null;
  }
  return (
    <h1 className="m-0 text-title3 font-semibold text-ink" style={{ textWrap: "pretty" }}>
      {summary.shortName}
      {summary.title !== undefined &&
        summary.title.length > 0 &&
        `. ${nonBreakingHyphen(summary.title)}`}
    </h1>
  );
};

const StatementDescriptionTab = ({
  adjustedNow,
  clockOffsetMs,
  deadlineNotes,
  hasDeadlines,
  isStatementPending,
  loadAttachment,
  onRetryStatement,
  phase,
  problemDetails,
  problemSummary,
  statement,
  statementError,
  contestRef,
}: WorkspaceStatementPaneProps): JSX.Element => {
  const m = useMessages();
  if (isStatementPending) {
    return <StatementSkeleton />;
  }
  if (statementError !== null && statementError !== undefined) {
    return (
      <PaneQueryError
        context={m.statementFailed}
        error={statementError}
        onRetry={onRetryStatement}
        resource="problem"
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-auto p-5" data-bj-reading="">
      <ProblemHeading summary={problemSummary} />
      <ProblemMetaRow phase={phase} problemDetails={problemDetails} />
      {hasDeadlines && problemSummary !== undefined && (
        <DeadlineStrip
          clockOffsetMs={clockOffsetMs}
          notes={deadlineNotes}
          nowMs={adjustedNow}
          problemId={problemSummary.id}
        />
      )}
      {statement !== undefined && (
        <StatementBody
          fallbackSamples={problemDetails?.samples ?? []}
          instance={contestRef.instance}
          loadAttachment={loadAttachment}
          statement={statement}
        />
      )}
    </div>
  );
};

const WorkspaceTabPanel = ({
  children,
  id,
  prefix,
  selected,
}: {
  readonly children: ReactNode;
  readonly id: "desc" | "subs";
  readonly prefix: string;
  readonly selected: boolean;
}): JSX.Element => (
  <div
    aria-labelledby={`${prefix}-tab-${id}`}
    className={selected ? "flex min-h-0 flex-1 flex-col" : undefined}
    hidden={!selected}
    id={`${prefix}-panel-${id}`}
    role="tabpanel"
    tabIndex={0}
  >
    {selected && children}
  </div>
);

const WorkspaceSubmissionsTab = (props: WorkspaceStatementPaneProps): JSX.Element => {
  const m = useMessages();
  if (props.openRunId === null && props.areRunsPending) {
    return <SubmissionsPanelSkeleton />;
  }
  if (props.openRunId === null && props.runsError !== undefined) {
    return (
      <PaneQueryError
        context={m.runsFailed}
        error={props.runsError.error}
        onRetry={props.runsError.retry}
      />
    );
  }
  return (
    <SubmissionsPanel
      contestRef={props.contestRef}
      editorCode={props.editorCode}
      languages={props.languages}
      onSelectRun={props.onSelectRun}
      openRunId={props.openRunId}
      runs={props.problemRuns}
      {...(props.problemSummary !== undefined && { problem: props.problemSummary })}
    />
  );
};

export const WorkspaceStatementPane = (props: WorkspaceStatementPaneProps): JSX.Element => {
  const m = useMessages();
  const leftTabsId = useId();

  return (
    <article
      className="flex min-h-0 flex-none scroll-mt-28 flex-col overflow-hidden rounded-lg border border-rule bg-card"
      data-bj-no-heading={props.leftTab === "subs" ? "" : undefined}
      data-bj-statement=""
      style={props.width === undefined ? undefined : { width: props.width }}
    >
      <div
        className="@container flex flex-none items-center justify-between border-b border-rule"
        data-toasts-below=""
      >
        <Tabs
          className="min-w-0 flex-1! border-b-0! pr-1!"
          idPrefix={leftTabsId}
          onChange={props.onChangeLeftTab}
          tabs={[
            { id: "desc", label: m.statement },
            {
              id: "subs",
              label: (
                <>
                  {m.submissions}{" "}
                  <span className="ml-1 font-normal text-faint">
                    {props.problemRuns.length > 0 ? props.problemRuns.length : ""}
                  </span>
                </>
              ),
            },
          ]}
          value={props.leftTab}
        />
        <div className="mr-2 flex h-11 flex-none items-center">
          <AskButton
            contestRef={props.contestRef}
            look="tab-row"
            {...(props.problemSummary !== undefined && { problemId: props.problemSummary.id })}
          />
        </div>
      </div>
      {props.statusFailure}
      {props.problemError !== null && (
        <PaneQueryError
          context={m.problemFailed}
          error={props.problemError}
          onRetry={props.onRetryProblem}
          resource="problem"
        />
      )}
      <WorkspaceTabPanel id="desc" prefix={leftTabsId} selected={props.leftTab === "desc"}>
        <StatementDescriptionTab {...props} />
      </WorkspaceTabPanel>
      <WorkspaceTabPanel id="subs" prefix={leftTabsId} selected={props.leftTab === "subs"}>
        <WorkspaceSubmissionsTab {...props} />
      </WorkspaceTabPanel>
    </article>
  );
};
