import { type JSX, useState } from "react";

import type {
  ContestRef,
  Language,
  LocalTest,
  ProblemId,
  ResourceLimits,
  Runner,
  SampleTest,
} from "@better-judge/contract";

import { useContestApp } from "../app/contest-app-provider.tsx";
import { ErrorPanel } from "../kit/feedback/error-panel.tsx";
import { Button } from "../kit/primitives/button.tsx";
import { Play, Spinner } from "../kit/primitives/icons.tsx";
import { CustomInputForm, SamplePreview } from "./local-run-inputs.tsx";
import {
  buildCustomTest,
  buildSampleTests,
  isLanguageLocallyRunnable,
  LOCAL_RUN_APPROXIMATION_NOTE,
  resolveLimits,
} from "./local-run-model.ts";
import { LocalRunResult } from "./local-run-result.tsx";
import { type LocalRunState, useLocalRunExecution } from "./use-local-run.ts";

export type LocalRunPanelProps = {
  readonly problemId: ProblemId;
  readonly language: Language | undefined;
  readonly source: string;
  readonly contestRef?: ContestRef;
  readonly loadPublishedCompilerOptions?: (signal: AbortSignal) => Promise<string | undefined>;
  readonly manualCompilerOptions?: string;
  readonly samples?: readonly SampleTest[];
  readonly limits?: ResourceLimits;
  readonly defaultLimits?: ResourceLimits;
  readonly className?: string;
};

type RunMode = "custom" | "samples";

const EMPTY_SAMPLES: readonly SampleTest[] = [];

type ToolbarProps = {
  readonly hasSamples: boolean;
  readonly effectiveMode: RunMode;
  readonly running: boolean;
  readonly onModeChange: (mode: RunMode) => void;
  readonly onRun: () => void;
  readonly onStop: () => void;
};

const LocalRunToolbar = ({
  effectiveMode,
  hasSamples,
  onModeChange,
  onRun,
  onStop,
  running,
}: ToolbarProps): JSX.Element => (
  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-4 py-2.5">
    <div className="flex items-center gap-1.5">
      {hasSamples && (
        <button
          aria-pressed={effectiveMode === "samples"}
          className={`bj-press hit-44 relative h-8 rounded-md border px-2.5 text-footnote ${
            effectiveMode === "samples"
              ? "border-ink bg-wash font-semibold text-ink"
              : "border-rule bg-card text-muted not-disabled:hover:bg-wash"
          }`}
          onClick={() => {
            onModeChange("samples");
          }}
          type="button"
        >
          На примерах
        </button>
      )}
      <button
        aria-pressed={effectiveMode === "custom"}
        className={`bj-press hit-44 relative h-8 rounded-md border px-2.5 text-footnote ${
          effectiveMode === "custom"
            ? "border-ink bg-wash font-semibold text-ink"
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
    {running ? (
      <Button onClick={onStop} size="sm" variant="danger">
        Остановить
      </Button>
    ) : (
      <Button disabled={running} onClick={onRun} size="sm" variant="primary">
        <Play size={14} />
        Запустить
      </Button>
    )}
  </div>
);

const LocalRunStatus = ({ state }: { readonly state: LocalRunState }): JSX.Element => (
  <>
    {state.running && (
      <div className="flex items-center gap-2 text-footnote text-muted" role="status">
        <Spinner size={15} />
        <span>Выполняется локальный запуск…</span>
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

const buildRunTests = (params: {
  readonly effectiveMode: RunMode;
  readonly samples: readonly SampleTest[];
  readonly customInput: string;
  readonly checkExpected: boolean;
  readonly customExpected: string;
}): readonly LocalTest[] =>
  params.effectiveMode === "samples"
    ? buildSampleTests(params.samples)
    : [
        buildCustomTest(
          params.customInput,
          params.checkExpected ? params.customExpected : undefined,
        ),
      ];

const buildResetKey = (id: ProblemId, language: Language | undefined): string =>
  `${id}\0${language?.id ?? ""}`;

const resolvePanelLimits = (
  limits: ResourceLimits | undefined,
  defaultLimits: ResourceLimits | undefined,
): Required<ResourceLimits> =>
  resolveLimits({
    ...(limits !== undefined && { limits }),
    ...(defaultLimits !== undefined && { defaultLimits }),
  });

const ActiveLocalRunPanel = ({
  className = "",
  contestRef,
  defaultLimits,
  language,
  limits,
  loadPublishedCompilerOptions,
  manualCompilerOptions,
  problemId,
  samples = EMPTY_SAMPLES,
  source,
  runner,
}: LocalRunPanelProps & { readonly runner: Runner; readonly language: Language }): JSX.Element => {
  const hasSamples = samples.length > 0;
  const [mode, setMode] = useState<RunMode>();
  const [sampleIndex, setSampleIndex] = useState(0);
  const [customInput, setCustomInput] = useState("");
  const [checkExpected, setCheckExpected] = useState(false);
  const [customExpected, setCustomExpected] = useState("");
  const execution = useLocalRunExecution(
    runner,
    JSON.stringify([buildResetKey(problemId, language), contestRef, manualCompilerOptions]),
  );

  const effectiveMode: RunMode = hasSamples && mode !== "custom" ? "samples" : "custom";

  const handleRun = (): void => {
    const tests = buildRunTests({
      effectiveMode,
      samples,
      customInput,
      checkExpected,
      customExpected,
    });
    const job = { language, source, tests, limits: resolvePanelLimits(limits, defaultLimits) };
    execution.start(
      manualCompilerOptions === undefined
        ? job
        : { ...job, compileOptions: { manual: manualCompilerOptions } },
      loadPublishedCompilerOptions,
    );
  };

  return (
    <section
      aria-label="Локальный запуск"
      className={`flex flex-col rounded-lg border border-rule bg-card ${className}`.trim()}
    >
      <LocalRunToolbar
        effectiveMode={effectiveMode}
        hasSamples={hasSamples}
        onModeChange={setMode}
        onRun={handleRun}
        onStop={execution.stop}
        running={execution.state.running}
      />
      <div className="flex flex-col gap-4 p-4">
        {effectiveMode === "samples" ? (
          <SamplePreview
            onSelectIndex={setSampleIndex}
            samples={samples}
            selectedIndex={sampleIndex}
          />
        ) : (
          <CustomInputForm
            checkExpected={checkExpected}
            disabled={execution.state.running}
            expected={customExpected}
            input={customInput}
            onCheckExpectedChange={setCheckExpected}
            onExpectedChange={setCustomExpected}
            onInputChange={setCustomInput}
          />
        )}
        <LocalRunStatus state={execution.state} />
        <p className="m-0 border-t border-rule pt-3 text-caption text-faint">
          {LOCAL_RUN_APPROXIMATION_NOTE}
        </p>
      </div>
    </section>
  );
};

/** Local browser execution panel wired to ContestApp.runner with samples, custom input, and cancellation. */
export const LocalRunPanel = (props: LocalRunPanelProps): JSX.Element | null => {
  const { runner } = useContestApp();
  const { className = "", language } = props;
  if (runner === undefined) {
    return null;
  }
  if (language === undefined || !isLanguageLocallyRunnable(runner, language)) {
    return (
      <section
        aria-label="Локальный запуск"
        className={`rounded-lg border border-rule bg-card px-4 py-3 text-footnote text-muted ${className}`.trim()}
      >
        Локальный запуск недоступен для выбранного языка.
      </section>
    );
  }
  return (
    <ActiveLocalRunPanel key={props.problemId} {...props} language={language} runner={runner} />
  );
};
