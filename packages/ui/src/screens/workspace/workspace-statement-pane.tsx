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

import { ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { StatementSkeleton } from "../../kit/feedback/skeletons.tsx";
import { Button } from "../../kit/primitives/button.tsx";
import { Tabs } from "../../kit/primitives/tabs.tsx";
import { describeUiError } from "../parts/error-view.ts";
import { formatMemoryBytes, formatTimeMs, nonBreakingHyphen } from "../parts/format.ts";
import { DeadlineStrip } from "./deadline-helpers.tsx";
import { StatementBody } from "./statement/statement-body.tsx";
import { SubmissionsPanel } from "./submissions-panel.tsx";

const PHASE_LABELS: Readonly<Record<NonNullable<ContestStatus["phase"]>, string>> = {
  notStarted: "Контест не начался",
  running: "Идёт",
  frozen: "Таблица заморожена",
  finished: "Контест завершён",
};

export type WorkspaceStatementPaneProps = {
  readonly contestRef: ContestRef;
  readonly problemSummary?: ProblemSummary | undefined;
  readonly problemDetails?: ProblemDetails | undefined;
  readonly statement?: Statement | undefined;
  readonly isStatementPending: boolean;
  readonly statementError: unknown;
  readonly onRetryStatement: () => void;
  readonly loadAttachment: AttachmentLoader;
  readonly phase?: ContestStatus["phase"];
  readonly hasDeadlines: boolean;
  readonly deadlineNotes: readonly DeadlineNote[];
  readonly adjustedNow: number;
  readonly leftTab: "desc" | "subs";
  readonly onChangeLeftTab: (tab: "desc" | "subs") => void;
  readonly problemRuns: readonly RunSummary[];
  readonly areRunsPending: boolean;
  readonly runsError: undefined | { readonly error: unknown; readonly retry: () => void };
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
  const phaseText = phase === undefined || phase === "running" ? undefined : PHASE_LABELS[phase];
  const timeMs = problemDetails?.limits.timeMs;
  const memoryBytes = problemDetails?.limits.memoryBytes;
  return (
    <div className="-mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-footnote text-muted">
      {timeMs !== undefined && (
        <span>
          Время <span className="text-ink">{formatTimeMs(timeMs)}</span>
        </span>
      )}
      {memoryBytes !== undefined && (
        <span>
          Память <span className="text-ink">{formatMemoryBytes(memoryBytes)}</span>
        </span>
      )}
      {problemDetails?.attempts !== undefined && (
        <span>
          Попыток <span className="text-ink">{problemDetails.attempts}</span>
        </span>
      )}
      {phaseText !== undefined && <span className="text-ink">{phaseText}</span>}
    </div>
  );
};

const PaneQueryError = ({
  error,
  onRetry,
}: {
  readonly error: unknown;
  readonly onRetry: () => void;
}): JSX.Element => {
  const copy = describeUiError(error);
  return (
    <div className="p-4">
      <ErrorPanel
        actions={
          <Button onClick={onRetry} size="sm" variant="primary">
            Повторить
          </Button>
        }
        description={copy.description}
        title={copy.title}
        {...(copy.summary !== undefined && { summary: copy.summary })}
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
    <h1 className="m-0 text-title3 font-semibold text-ink">
      {summary.shortName}
      {summary.title !== undefined &&
        summary.title.length > 0 &&
        `. ${nonBreakingHyphen(summary.title)}`}
    </h1>
  );
};

const StatementDescriptionTab = ({
  adjustedNow,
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
}: Pick<
  WorkspaceStatementPaneProps,
  | "adjustedNow"
  | "deadlineNotes"
  | "hasDeadlines"
  | "isStatementPending"
  | "loadAttachment"
  | "onRetryStatement"
  | "phase"
  | "problemDetails"
  | "problemSummary"
  | "statement"
  | "statementError"
>): JSX.Element => {
  if (isStatementPending) {
    return <StatementSkeleton />;
  }
  if (statementError !== null && statementError !== undefined) {
    return <PaneQueryError error={statementError} onRetry={onRetryStatement} />;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-auto p-5">
      <ProblemHeading summary={problemSummary} />
      <ProblemMetaRow phase={phase} problemDetails={problemDetails} />
      {hasDeadlines && problemSummary !== undefined && (
        <DeadlineStrip notes={deadlineNotes} nowMs={adjustedNow} problemId={problemSummary.id} />
      )}
      {statement !== undefined && (
        <StatementBody
          fallbackSamples={problemDetails?.samples ?? []}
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
  if (props.openRunId === null && props.areRunsPending) {
    return (
      <span className="p-5 text-subhead text-muted" role="status">
        Загружаем посылки…
      </span>
    );
  }
  if (props.openRunId === null && props.runsError !== undefined) {
    return <PaneQueryError error={props.runsError.error} onRetry={props.runsError.retry} />;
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
  const leftTabsId = useId();

  return (
    <article
      className="flex min-h-0 flex-none flex-col overflow-hidden rounded-lg border border-rule bg-card"
      style={props.width === undefined ? undefined : { width: props.width }}
    >
      <Tabs
        idPrefix={leftTabsId}
        onChange={props.onChangeLeftTab}
        tabs={[
          { id: "desc", label: "Описание" },
          {
            id: "subs",
            label: (
              <>
                Посылки{" "}
                <span className="ml-1 font-normal text-faint">
                  {props.problemRuns.length > 0 ? props.problemRuns.length : ""}
                </span>
              </>
            ),
          },
        ]}
        value={props.leftTab}
      />
      <WorkspaceTabPanel id="desc" prefix={leftTabsId} selected={props.leftTab === "desc"}>
        <StatementDescriptionTab
          adjustedNow={props.adjustedNow}
          deadlineNotes={props.deadlineNotes}
          hasDeadlines={props.hasDeadlines}
          isStatementPending={props.isStatementPending}
          loadAttachment={props.loadAttachment}
          onRetryStatement={props.onRetryStatement}
          statementError={props.statementError}
          {...(props.phase !== undefined && { phase: props.phase })}
          {...(props.problemDetails !== undefined && { problemDetails: props.problemDetails })}
          {...(props.problemSummary !== undefined && { problemSummary: props.problemSummary })}
          {...(props.statement !== undefined && { statement: props.statement })}
        />
      </WorkspaceTabPanel>
      <WorkspaceTabPanel id="subs" prefix={leftTabsId} selected={props.leftTab === "subs"}>
        <WorkspaceSubmissionsTab {...props} />
      </WorkspaceTabPanel>
    </article>
  );
};
