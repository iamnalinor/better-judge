import { type JSX, type RefObject, useLayoutEffect, useRef } from "react";

import type {
  ContestRef,
  Language,
  ProblemSummary,
  RunDetails,
  RunId,
  RunSummary,
} from "@better-judge/contract";

import { useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { isTransitionalVerdict } from "../../kit/display/verdict.tsx";
import { ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { RunPanelSkeleton } from "../../kit/feedback/skeletons.tsx";
import { Button } from "../../kit/primitives/button.tsx";
import { ChevronLeft, External } from "../../kit/primitives/icons.tsx";
import { contestHref } from "../../router/paths.ts";
import { describeUiError } from "../parts/error-view.ts";
import { firstErrorLine } from "../parts/run-detail/compiler-log.tsx";
import { RunCode, type RunCodeHandle } from "../parts/run-detail/run-code.tsx";
import { RunEvidence } from "../parts/run-detail/run-evidence.tsx";
import { RunFacts } from "../parts/run-detail/run-facts.tsx";
import { RunVerdict } from "../parts/run-detail/run-verdict.tsx";
import { useRunQuery } from "../parts/session-queries.ts";

const EmbeddedRunContent = ({
  activeRun,
  contestRef,
  editorCode,
  language,
  onBack,
  problem,
  runCodeRef,
}: {
  readonly activeRun: RunDetails;
  readonly contestRef: ContestRef;
  readonly editorCode: string;
  readonly language?: Language;
  readonly onBack: () => void;
  readonly problem?: ProblemSummary;
  readonly runCodeRef: RefObject<null | RunCodeHandle>;
}): JSX.Element => {
  const router = useRouterAdapter();
  const Link = router.Link;
  const shouldShowCode =
    activeRun.source !== undefined && !isTransitionalVerdict(activeRun.verdict);

  return (
    <div className="bj-fade-in flex flex-col gap-5 px-5 pt-3 pb-5">
      <div className="-ml-2 flex items-center gap-1 text-footnote">
        <button
          className="not-disabled:hover:bg-wash bj-press flex h-8 items-center gap-1 rounded-md border-0 bg-transparent px-2 text-muted"
          onClick={onBack}
          type="button"
        >
          <ChevronLeft size={14} />
          Посылки
        </button>
        <span aria-hidden="true" className="text-faint">
          /
        </span>
        <span className="px-1.5 font-semibold text-ink">{activeRun.id}</span>
        <span className="flex-1" />
        <Link
          className="bj-quiet flex h-8 items-center gap-1.5 text-muted"
          title="Открыть страницу посылки"
          to={contestHref.run(router.basePath, contestRef.contestId, activeRun.id)}
        >
          Страница посылки
          <External size={13} />
        </Link>
      </div>
      <RunVerdict run={activeRun} size="panel" />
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
      {shouldShowCode && (
        <RunCode
          against={{ code: editorCode, label: "редактором", older: false }}
          code={activeRun.source}
          key={activeRun.id}
          ref={runCodeRef}
          size="panel"
        />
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
  const runCodeRef = useRef<null | RunCodeHandle>(null);
  const runQuery = useRunQuery(contestRef, runId, {
    ...(initialSummary !== undefined && { initialVerdict: initialSummary.verdict }),
    poll: true,
  });

  const run = runQuery.data;
  useLayoutEffect(() => {
    const line = run?.verdict.kind === "CE" ? firstErrorLine(run.compilerLog) : null;
    if (line === null) {
      runCodeRef.current?.clear();
    } else {
      runCodeRef.current?.highlight(line);
    }
  }, [run?.compilerLog, run?.id, run?.verdict.kind]);

  if (runQuery.isPending) {
    return <RunPanelSkeleton />;
  }
  if (runQuery.isError) {
    const copy = describeUiError(runQuery.error);
    return (
      <div className="p-4">
        <ErrorPanel
          actions={
            <Button
              onClick={() => {
                void runQuery.refetch();
              }}
              size="sm"
              variant="primary"
            >
              Повторить
            </Button>
          }
          description={copy.description}
          summary={copy.summary}
          title={copy.title}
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
      onBack={onBack}
      runCodeRef={runCodeRef}
      {...(language !== undefined && { language })}
      {...(problem !== undefined && { problem })}
    />
  );
};
