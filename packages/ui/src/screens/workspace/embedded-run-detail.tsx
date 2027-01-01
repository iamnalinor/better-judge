import type { JSX, RefObject } from "react";

import type {
  ContestRef,
  Language,
  ProblemSummary,
  RunDetails,
  RunId,
  RunSummary,
} from "@better-judge/contract";

import { useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { useMessages } from "../../i18n/messages.ts";
import { ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { RunPanelSkeleton } from "../../kit/feedback/skeletons.tsx";
import { RetryButton } from "../../kit/primitives/button.tsx";
import { ChevronLeft, External } from "../../kit/primitives/icons.tsx";
import { contestHref } from "../../router/paths.ts";
import { describeUiError, errorPanelSummary, withCopyableMessage } from "../parts/error-view.ts";
import { useHighlightedRunCode } from "../parts/run-detail/compiler-log.tsx";
import { RunCode, type RunCodeHandle } from "../parts/run-detail/run-code.tsx";
import { RunEvidence } from "../parts/run-detail/run-evidence.tsx";
import { RunFacts } from "../parts/run-detail/run-facts.tsx";
import { RunSourceError } from "../parts/run-detail/run-source-error.tsx";
import { RunVerdict } from "../parts/run-detail/run-verdict.tsx";
import { useRunQuery } from "../parts/session-queries.ts";

const EmbeddedRunContent = ({
  activeRun,
  contestRef,
  editorCode,
  isRetrying,
  language,
  onBack,
  onRetry,
  problem,
  runCodeRef,
}: {
  readonly activeRun: RunDetails;
  readonly contestRef: ContestRef;
  readonly editorCode: string;
  readonly isRetrying: boolean;
  readonly language?: Language;
  readonly onBack: () => void;
  readonly onRetry: () => unknown;
  readonly problem?: ProblemSummary;
  readonly runCodeRef: RefObject<null | RunCodeHandle>;
}): JSX.Element => {
  const m = useMessages();
  const router = useRouterAdapter();
  const Link = router.Link;

  return (
    <div className="bj-fade-in flex flex-col gap-5 px-5 pt-3 pb-5">
      <div className="-ml-2 flex items-center gap-1 text-footnote">
        <button
          className="bj-press flex h-8 items-center gap-1 rounded-md border-0 bg-transparent px-2 text-muted not-disabled:hover:bg-wash"
          onClick={onBack}
          type="button"
        >
          <ChevronLeft size={14} />
          {m.submissions}
        </button>
        <span aria-hidden="true" className="text-faint">
          /
        </span>
        <span className="px-1.5 font-semibold text-ink">{activeRun.id}</span>
        <span className="flex-1" />
        <Link
          className="flex h-8 items-center gap-1.5 text-muted not-disabled:hover:text-ink"
          title={m.openRun}
          to={contestHref.run(router.basePath, contestRef.contestId, activeRun.id)}
        >
          {m.runPage}
          <External size={13} />
        </Link>
      </div>
      <RunVerdict key={activeRun.id} run={activeRun} size="panel" />
      <RunFacts
        contestId={contestRef.contestId}
        run={activeRun}
        size="panel"
        {...(language !== undefined && { language })}
        {...(problem !== undefined && { problem })}
      />
      <RunEvidence
        contestRef={contestRef}
        onJumpLine={(line) => {
          runCodeRef.current?.reveal(line);
        }}
        run={activeRun}
        size="panel"
      />
      {activeRun.source !== undefined && (
        <RunCode
          against={{ code: editorCode, label: m.editorComparison, older: false }}
          code={activeRun.source}
          key={activeRun.id}
          ref={runCodeRef}
          size="panel"
        />
      )}
      {activeRun.source === undefined && activeRun.sourceError !== undefined && (
        <RunSourceError error={activeRun.sourceError} isRetrying={isRetrying} onRetry={onRetry} />
      )}
    </div>
  );
};

export type EmbeddedRunDetailProps = {
  readonly contestRef: ContestRef;
  readonly runId: RunId;
  readonly initialSummary?: RunSummary;
  readonly problem?: ProblemSummary;
  readonly languages: readonly Language[];
  readonly editorCode: string;
  readonly onBack: () => void;
};

export const EmbeddedRunDetail = ({
  contestRef,
  editorCode,
  initialSummary,
  languages,
  onBack,
  problem,
  runId,
}: EmbeddedRunDetailProps): JSX.Element => {
  const m = useMessages();
  const runQuery = useRunQuery(contestRef, runId, {
    ...(initialSummary !== undefined && { initialVerdict: initialSummary.verdict }),
    poll: true,
  });

  const run = runQuery.data;
  const runCodeRef = useHighlightedRunCode(run);

  if (runQuery.isPending) {
    return <RunPanelSkeleton />;
  }
  if (runQuery.isError) {
    const copy = withCopyableMessage(describeUiError(runQuery.error, m));
    const operation = /^\d{1,15}$/u.test(runId) ? m.loadRunFailedId(runId) : m.loadRunFailed;
    return (
      <div className="p-4">
        <ErrorPanel
          actions={
            <RetryButton
              onClick={async () => await runQuery.refetch()}
              size="sm"
              {...(copy.retryAt !== undefined && { retryAt: copy.retryAt })}
            />
          }
          compact
          description={copy.description}
          summary={errorPanelSummary(copy)}
          title={copy.kind === "timeout" ? copy.title : operation}
        />
      </div>
    );
  }
  const activeRun = runQuery.data;
  const language = languages.find((item) => item.id === activeRun.languageId);

  return (
    <EmbeddedRunContent
      activeRun={activeRun}
      contestRef={contestRef}
      editorCode={editorCode}
      isRetrying={runQuery.isFetching}
      onBack={onBack}
      onRetry={async () => await runQuery.refetch()}
      runCodeRef={runCodeRef}
      {...(language !== undefined && { language })}
      {...(problem !== undefined && { problem })}
    />
  );
};
