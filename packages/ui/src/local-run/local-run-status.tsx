import { type JSX, useEffect, useState } from "react";

import type { RunProgress } from "@better-judge/contract";

import type { LocalRunState } from "./use-local-run.ts";

import { ErrorPanel } from "../kit/feedback/error-panel.tsx";
import { LocalRunResult } from "./local-run-result.tsx";

/** A quick compilation keeps the run's label; one that lasts this long gets its own. */
const COMPILE_LABEL_DELAY_MS = 600;

const formatMegabytes = (bytes: number): string =>
  `${(bytes / 1024 / 1024).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} МБ`;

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

const progressLabel = (progress: RunProgress | undefined, isLongCompile: boolean): string => {
  switch (progress?.phase) {
    case "download": {
      return progress.loadedBytes > 0
        ? `Загрузка среды запуска: ${formatMegabytes(progress.loadedBytes)}`
        : "Загрузка среды запуска";
    }
    case "start": {
      return "Подготовка среды запуска";
    }
    case "test": {
      return `Тест ${String(progress.index)} из ${String(progress.total)}`;
    }
    case "compile":
    case undefined: {
      return isLongCompile ? "Компиляция" : "Запуск";
    }
  }
};

/** What a screen reader announces: the phase only, not every megabyte or test of it. */
const phaseAnnouncement = (progress: RunProgress | undefined, label: string): string => {
  switch (progress?.phase) {
    case "download": {
      return "Загрузка среды запуска";
    }
    case "test": {
      return `Проверка на ${String(progress.total)} ${testsLocative(progress.total)}`;
    }
    case "compile":
    case "start":
    case undefined: {
      return label;
    }
  }
};

/** «на 1 тесте», «на 21 тесте», «на 11 тестах». */
const testsLocative = (count: number): string =>
  count % 10 === 1 && count % 100 !== 11 ? "тесте" : "тестах";

const WorkspaceRunProgress = ({
  progress,
}: {
  readonly progress: RunProgress | undefined;
}): JSX.Element => {
  const test = progress?.phase === "test" ? progress : undefined;
  const label = progressLabel(progress, useIsLongCompile(progress));
  return (
    <div className="m-auto flex w-full flex-col items-center gap-3">
      <span aria-hidden="true" className="bj-workspace-run-label">
        {label}
      </span>
      <span className="sr-only" role="status">
        {phaseAnnouncement(progress, label)}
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

export const LocalRunStatus = ({ state }: { readonly state: LocalRunState }): JSX.Element => (
  <>
    {state.running && <WorkspaceRunProgress progress={state.progress} />}
    {state.cancelled && !state.running && state.error === null && state.report === null && (
      <div className="text-footnote text-muted" role="status">
        Локальный запуск отменён.
      </div>
    )}
    {state.error !== null && (
      <ErrorPanel compact summary={state.error} title="Ошибка локального запуска" />
    )}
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
