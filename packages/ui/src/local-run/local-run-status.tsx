import { type JSX, useEffect, useState } from "react";

import type { RunProgress } from "@better-judge/contract";

import { type Messages, useMessages } from "../i18n/messages.ts";
import { ErrorPanel } from "../kit/feedback/error-panel.tsx";
import { LocalRunResult } from "./local-run-result.tsx";
import { formatRunError, type LocalRunState } from "./use-local-run.ts";

/** A quick compilation keeps the run's label; one that lasts this long gets its own. */
const COMPILE_LABEL_DELAY_MS = 600;

const formatMegabytes = (m: Messages, bytes: number): string =>
  m.megabytes(m.number(bytes / 1024 / 1024, 1));

const useIsLongCompile = (progress: RunProgress | undefined): boolean => {
  const isCompiling = progress?.phase === "compile";
  const [isLong, setIsLong] = useState(false);
  useEffect(() => {
    if (!isCompiling) {
      return;
    }
    const timer = setTimeout(() => {
      setIsLong(true);
    }, COMPILE_LABEL_DELAY_MS);
    return () => {
      clearTimeout(timer);
      setIsLong(false);
    };
  }, [isCompiling]);
  return isCompiling && isLong;
};

const progressLabel = (
  m: Messages,
  progress: RunProgress | undefined,
  isLongCompile: boolean,
): string => {
  switch (progress?.phase) {
    case "download": {
      return progress.loadedBytes > 0
        ? m.runtimeProgress(formatMegabytes(m, progress.loadedBytes))
        : m.loadingRuntime;
    }
    case "start": {
      return m.startingRuntime;
    }
    case "test": {
      return m.testOf(progress.index, progress.total);
    }
    case "compile":
    case undefined: {
      return isLongCompile ? m.compiling : m.running;
    }
  }
};

/** What a screen reader announces: the phase only, not every megabyte or test of it. */
const phaseAnnouncement = (
  m: Messages,
  progress: RunProgress | undefined,
  label: string,
): string => {
  switch (progress?.phase) {
    case "download": {
      return m.loadingRuntime;
    }
    case "test": {
      return m.testCount(progress.total);
    }
    case "compile":
    case "start":
    case undefined: {
      return label;
    }
  }
};

const WorkspaceRunProgress = ({
  progress,
}: {
  readonly progress: RunProgress | undefined;
}): JSX.Element => {
  const m = useMessages();
  const test = progress?.phase === "test" ? progress : undefined;
  const label = progressLabel(m, progress, useIsLongCompile(progress));
  return (
    <div className="m-auto flex w-full flex-col items-center gap-3">
      <span aria-hidden="true" className="bj-workspace-run-label">
        {label}
      </span>
      <span className="sr-only" role="status">
        {phaseAnnouncement(m, progress, label)}
      </span>
      <progress
        aria-label={m.progress}
        className="sr-only"
        {...(test !== undefined && { max: test.total, value: test.index - 1 })}
      />
      <div aria-hidden="true" className="bj-workspace-run-track">
        {test === undefined ? (
          <div className="bj-workspace-run-fill bj-workspace-run-fill-moving" />
        ) : (
          <div
            className="bj-workspace-run-fill"
            key="tests"
            style={{ width: `${String(((test.index - 1) / test.total) * 100)}%` }}
          />
        )}
      </div>
    </div>
  );
};

export const LocalRunStatus = ({ state }: { readonly state: LocalRunState }): JSX.Element => {
  const m = useMessages();
  return (
    <>
      {state.running && <WorkspaceRunProgress progress={state.progress} />}
      {state.cancelled && !state.running && state.error === null && state.report === null && (
        <div className="text-footnote text-muted" role="status">
          {m.canceled}
        </div>
      )}
      {state.error !== null && (
        <ErrorPanel compact summary={formatRunError(state.error, m)} title={m.runFailed} />
      )}
      {state.report !== null && (
        <LocalRunResult report={state.report} submittedTests={state.submittedTests} />
      )}
    </>
  );
};

export const WorkspaceRunResult = ({
  canRun,
  state,
}: {
  readonly canRun: boolean;
  readonly state: LocalRunState;
}): JSX.Element => {
  const m = useMessages();
  if (state.running) {
    return <WorkspaceRunProgress progress={state.progress} />;
  }
  if (state.report === null && state.error === null) {
    if (state.cancelled) {
      return (
        <p className="bj-workspace-run-label m-auto" role="status">
          {m.stopped}
        </p>
      );
    }
    return (
      <p className="m-auto text-center text-faint">
        {canRun ? m.resultPlaceholder : m.localUnavailable}
      </p>
    );
  }
  return <LocalRunStatus state={state} />;
};
