import type { JSX } from "react";

import type { RunProgress } from "@better-judge/contract";

import type { LocalRunState } from "./use-local-run.ts";

import { ErrorPanel } from "../kit/feedback/error-panel.tsx";
import { LocalRunResult } from "./local-run-result.tsx";

export const LocalRunStatus = ({ state }: { readonly state: LocalRunState }): JSX.Element => (
  <>
    {state.cancelled && !state.running && state.error === null && state.report === null && (
      <div className="text-footnote text-muted" role="status">
        Локальный запуск отменён.
      </div>
    )}
    {state.error !== null && <ErrorPanel summary={state.error} title="Ошибка локального запуска" />}
    {state.report !== null && (
      <LocalRunResult report={state.report} submittedTests={state.submittedTests} />
    )}
  </>
);

const WorkspaceRunProgress = ({
  progress,
}: {
  readonly progress: RunProgress | undefined;
}): JSX.Element => {
  const test = progress?.phase === "test" ? progress : undefined;
  const starting = progress === undefined ? "Запуск" : "Компиляция";
  const label =
    test === undefined ? starting : `Тест ${String(test.index)} из ${String(test.total)}`;
  return (
    <div className="m-auto flex w-full flex-col items-center gap-3">
      <span className="bj-workspace-run-label" role="status">
        {label}
      </span>
      <progress
        aria-label="Ход локального запуска"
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

export const WorkspaceRunResult = ({
  canRun,
  state,
}: {
  readonly canRun: boolean;
  readonly state: LocalRunState;
}): JSX.Element => {
  if (state.running) {
    return <WorkspaceRunProgress progress={state.progress} />;
  }
  if (state.report === null && state.error === null) {
    if (state.cancelled) {
      return (
        <p className="bj-workspace-run-label m-auto" role="status">
          Запуск остановлен
        </p>
      );
    }
    return (
      <p className="m-auto text-center text-faint">
        {canRun ? "Здесь появится результат" : "Локальный запуск недоступен."}
      </p>
    );
  }
  return <LocalRunStatus state={state} />;
};
