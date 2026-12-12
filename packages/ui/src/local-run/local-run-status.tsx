import type { JSX } from "react";

import type { LocalRunState } from "./use-local-run.ts";

import { ErrorPanel } from "../kit/feedback/error-panel.tsx";
import { Spinner } from "../kit/primitives/icons.tsx";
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

export const WorkspaceRunResult = ({
  canRun,
  state,
}: {
  readonly canRun: boolean;
  readonly state: LocalRunState;
}): JSX.Element => {
  if (state.running) {
    return (
      <div className="m-auto flex items-center gap-2 text-muted" role="status">
        <Spinner />
        Запуск
      </div>
    );
  }
  if (state.report === null && state.error === null && !state.cancelled) {
    return (
      <p className="m-auto text-center text-faint">
        {canRun ? "Здесь появится результат" : "Локальный запуск недоступен."}
      </p>
    );
  }
  return <LocalRunStatus state={state} />;
};
