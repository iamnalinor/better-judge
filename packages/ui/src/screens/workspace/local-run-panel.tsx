import { type JSX, useState } from "react";

import type {
  ContestRef,
  Language,
  LocalTest,
  ProblemId,
  ResourceLimits,
  RunReport,
  SampleTest,
} from "@better-judge/contract";

import { useContestApp } from "../../app/contest-app-provider.tsx";
import { ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { Button } from "../../kit/primitives/button.tsx";
import { Play, Spinner } from "../../kit/primitives/icons.tsx";
import { Kbd, SHORTCUTS } from "../../kit/primitives/kbd.tsx";
import { WorkspaceLocalRunResult } from "./local-run-result.tsx";
import {
  type PublishedOptionsLoader,
  useWorkspaceLocalRunner,
} from "./use-workspace-local-runner.ts";

type RunMode = "custom" | "samples";

const DEFAULT_LIMITS: Required<ResourceLimits> = {
  timeMs: 2000,
  memoryBytes: 256 * 1024 * 1024,
};

const buildTests = (
  mode: RunMode,
  samples: readonly SampleTest[],
  customInput: string,
): readonly LocalTest[] =>
  mode === "samples"
    ? samples.map((sample, index) => ({
        id: `sample-${index + 1}`,
        input: sample.input,
        ...(sample.expected !== undefined && { expected: sample.expected }),
      }))
    : [{ id: "custom", input: customInput }];

const SampleList = ({ samples }: { readonly samples: readonly SampleTest[] }): JSX.Element =>
  samples.length === 0 ? (
    <p className="m-0 text-footnote text-faint">Примеры ввода и вывода не указаны.</p>
  ) : (
    <div className="flex flex-col gap-3">
      {samples.map((sample, idx) => (
        // eslint-disable-next-line @eslint-react/no-array-index-key -- positional problem samples
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" key={idx}>
          <div className="rounded-md bg-wash2 px-3 py-2">
            <div className="mb-1 text-caption text-faint">{`Пример ${idx + 1} · Ввод`}</div>
            <pre className="m-0 overflow-x-auto font-mono text-caption text-ink">
              {sample.input}
            </pre>
          </div>
          {sample.expected !== undefined && (
            <div className="rounded-md bg-wash2 px-3 py-2">
              <div className="mb-1 text-caption text-faint">{`Пример ${idx + 1} · Вывод`}</div>
              <pre className="m-0 overflow-x-auto font-mono text-caption text-ink">
                {sample.expected}
              </pre>
            </div>
          )}
        </div>
      ))}
    </div>
  );

const LocalRunToolbar = ({
  canRun,
  effectiveMode,
  hasSamples,
  isRunning,
  onModeChange,
  onRun,
  onStop,
  samplesCount,
}: {
  readonly canRun: boolean;
  readonly effectiveMode: RunMode;
  readonly hasSamples: boolean;
  readonly isRunning: boolean;
  readonly onModeChange: (mode: RunMode) => void;
  readonly onRun: () => void;
  readonly onStop: () => void;
  readonly samplesCount: number;
}): JSX.Element => (
  <div className="flex min-h-11 flex-none flex-wrap items-center justify-between gap-2 border-b border-rule px-4 py-1.5">
    <div className="flex items-center gap-1.5">
      {hasSamples && (
        <button
          aria-pressed={effectiveMode === "samples"}
          className={`bj-press hit-44 relative h-8 rounded-md border px-2.5 text-footnote ${
            effectiveMode === "samples"
              ? "border-ink bg-wash text-ink"
              : "border-rule bg-card text-muted not-disabled:hover:bg-wash"
          }`}
          onClick={() => {
            onModeChange("samples");
          }}
          type="button"
        >
          Примеры <span className="ml-1 font-normal text-faint">{samplesCount}</span>
        </button>
      )}
      <button
        aria-pressed={effectiveMode === "custom"}
        className={`bj-press hit-44 relative h-8 rounded-md border px-2.5 text-footnote ${
          effectiveMode === "custom"
            ? "border-ink bg-wash text-ink"
            : "border-rule bg-card text-muted not-disabled:hover:bg-wash"
        }`}
        onClick={() => {
          onModeChange("custom");
        }}
        type="button"
      >
        Свой ввод
      </button>
    </div>
    {canRun &&
      (isRunning ? (
        <Button onClick={onStop} size="sm" variant="danger">
          Остановить
        </Button>
      ) : (
        <Button onClick={onRun} size="sm" variant="primary">
          <Play size={14} />
          Запустить
        </Button>
      ))}
  </div>
);

const LocalRunStatusBody = ({
  state,
}: {
  readonly state: ReturnType<typeof useWorkspaceLocalRunner>["state"];
}): JSX.Element => (
  <>
    {state.isRunning && (
      <div className="flex items-center gap-2 text-footnote text-muted" role="status">
        <Spinner size={14} />
        <span>Выполняется локальный запуск…</span>
      </div>
    )}
    {state.isCancelled && !state.isRunning && state.error === null && state.report === null && (
      <div className="text-footnote text-muted" role="status">
        Локальный запуск отменён.
      </div>
    )}
    {state.error !== null && <ErrorPanel summary={state.error} title="Ошибка локального запуска" />}
    {state.report !== null && (
      <WorkspaceLocalRunResult report={state.report} submittedTests={state.submittedTests} />
    )}
  </>
);

const LocalRunInputArea = ({
  customInput,
  effectiveMode,
  isRunning,
  onCustomInputChange,
  samples,
}: {
  readonly customInput: string;
  readonly effectiveMode: RunMode;
  readonly isRunning: boolean;
  readonly onCustomInputChange: (value: string) => void;
  readonly samples: readonly SampleTest[];
}): JSX.Element =>
  effectiveMode === "samples" ? (
    <SampleList samples={samples} />
  ) : (
    <textarea
      aria-label="Свой ввод"
      className="min-h-20 w-full resize-y rounded-md border border-rule bg-paper px-3 py-2 font-mono text-caption text-ink outline-none focus:border-ink"
      disabled={isRunning}
      onChange={(event) => {
        onCustomInputChange(event.target.value);
      }}
      placeholder="Входные данные для локального запуска…"
      spellCheck={false}
      value={customInput}
    />
  );

const LocalRunFooter = (): JSX.Element => (
  <div className="hidden min-h-9 flex-none flex-wrap items-center gap-x-5 border-t border-rule px-5 py-1.5 text-caption text-faint lg:flex">
    <span className="inline-flex items-center gap-1.5">
      <span>Отправить</span>
      <Kbd keys={SHORTCUTS.submit} />
    </span>
  </div>
);

export type WorkspaceLocalRunPanelProps = {
  readonly code: string;
  readonly contestRef?: ContestRef | undefined;
  readonly language?: Language | undefined;
  readonly limits: ResourceLimits;
  readonly loadPublishedCompilerOptions?: PublishedOptionsLoader | undefined;
  readonly manualOverride: null | string;
  readonly onReport?: (report: RunReport) => void;
  readonly problemId: ProblemId;
  readonly samples: readonly SampleTest[];
};

const buildResetKey = (params: {
  readonly contestRef: ContestRef | undefined;
  readonly language: Language | undefined;
  readonly manualOverride: null | string;
  readonly problemId: ProblemId;
}): string =>
  JSON.stringify([
    params.contestRef?.instance.origin ?? "",
    params.contestRef?.contestId ?? "",
    params.problemId,
    params.language?.id ?? "",
    params.manualOverride,
  ]);

/** Default workspace local-run card with sample/custom execution wired to ContestApp.runner. */
export const WorkspaceLocalRunPanel = ({
  code,
  contestRef,
  language,
  limits,
  loadPublishedCompilerOptions,
  manualOverride,
  onReport,
  problemId,
  samples,
}: WorkspaceLocalRunPanelProps): JSX.Element => {
  const { runner } = useContestApp();
  const hasSamples = samples.length > 0;
  const [mode, setMode] = useState<RunMode>();
  const [customInput, setCustomInput] = useState("");
  const effectiveMode: RunMode = hasSamples && mode !== "custom" ? "samples" : "custom";
  const execution = useWorkspaceLocalRunner(
    runner,
    buildResetKey({ contestRef, language, manualOverride, problemId }),
    onReport,
  );
  const canRun =
    runner !== undefined &&
    language?.toolchain !== undefined &&
    runner.families.includes(language.toolchain.family);

  const handleRun = (): void => {
    if (language === undefined) {
      return;
    }
    execution.start(
      {
        language,
        source: code,
        tests: buildTests(effectiveMode, samples, customInput),
        limits: {
          timeMs: limits.timeMs ?? DEFAULT_LIMITS.timeMs,
          memoryBytes: limits.memoryBytes ?? DEFAULT_LIMITS.memoryBytes,
        },
      },
      manualOverride,
      loadPublishedCompilerOptions,
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <LocalRunToolbar
        canRun={canRun}
        effectiveMode={effectiveMode}
        hasSamples={hasSamples}
        isRunning={execution.state.isRunning}
        onModeChange={setMode}
        onRun={handleRun}
        onStop={execution.stop}
        samplesCount={samples.length}
      />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-4 py-3">
        <LocalRunStatusBody state={execution.state} />
        <LocalRunInputArea
          customInput={customInput}
          effectiveMode={effectiveMode}
          isRunning={execution.state.isRunning}
          onCustomInputChange={setCustomInput}
          samples={samples}
        />
      </div>
      <LocalRunFooter />
    </div>
  );
};
