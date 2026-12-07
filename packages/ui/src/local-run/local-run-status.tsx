import type { JSX } from "react";

import type { LocalRunState } from "./use-local-run.ts";

import { ErrorPanel } from "../kit/feedback/error-panel.tsx";
import { Spinner } from "../kit/primitives/icons.tsx";
import { LocalRunResult } from "./local-run-result.tsx";

export const LocalRunStatus = ({ state }: { readonly state: LocalRunState }): JSX.Element => (
  <>
    {state.running && (
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1" role="status">
        <span className="text-muted">
          <Spinner />
        </span>
        <span className="text-body font-semibold">Запуск</span>
      </div>
    )}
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

export const WorkspaceRunResult = ({
  canRun,
  execution,
}: {
  readonly canRun: boolean;
  readonly execution: { readonly state: LocalRunState; readonly stop: () => void };
}): JSX.Element => {
  const { state, stop } = execution;
  if (!state.running && state.report === null && state.error === null && !state.cancelled) {
    return (
      <p className="m-auto text-center text-faint">
        {canRun ? "Здесь появится результат" : "Локальный запуск недоступен."}
      </p>
    );
  }
  return (
    <>
      <LocalRunStatus state={state} />
      {state.running && (
        <button
          className="self-center rounded-md border border-rule px-3 py-1.5 text-footnote"
          onClick={stop}
          type="button"
        >
          Остановить
        </button>
      )}
    </>
  );
};
