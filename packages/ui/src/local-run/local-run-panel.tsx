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
import { Spinner } from "../kit/primitives/icons.tsx";
import {
  CustomInputForm,
  type LocalRunMode,
  LocalRunToolbar,
  SamplePreview,
} from "./local-run-inputs.tsx";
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
  readonly embedded?: boolean;
  readonly showWithoutRunner?: boolean;
};

type RunMode = LocalRunMode;

const EMPTY_SAMPLES: readonly SampleTest[] = [];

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

const resolvePanelLimits = (
  limits: ResourceLimits | undefined,
  defaultLimits: ResourceLimits | undefined,
): Required<ResourceLimits> =>
  resolveLimits({
    ...(limits !== undefined && { limits }),
    ...(defaultLimits !== undefined && { defaultLimits }),
  });

const LocalRunFooterNote = ({
  canRun,
  hasRunner,
}: {
  readonly canRun: boolean;
  readonly hasRunner: boolean;
}): JSX.Element => {
  let text = LOCAL_RUN_APPROXIMATION_NOTE;
  if (!canRun) {
    text = hasRunner
      ? "Локальный запуск недоступен для выбранного языка."
      : "Локальный раннер недоступен.";
  }
  return <p className="m-0 border-t border-rule pt-3 text-caption text-faint">{text}</p>;
};

const LocalRunBody = ({
  canRun,
  checkExpected,
  customExpected,
  customInput,
  effectiveMode,
  embedded,
  hasRunner,
  onCheckExpectedChange,
  onCustomExpectedChange,
  onCustomInputChange,
  onSelectIndex,
  sampleIndex,
  samples,
  state,
}: {
  readonly canRun: boolean;
  readonly checkExpected: boolean;
  readonly customExpected: string;
  readonly customInput: string;
  readonly effectiveMode: RunMode;
  readonly embedded: boolean;
  readonly hasRunner: boolean;
  readonly onCheckExpectedChange: (isChecked: boolean) => void;
  readonly onCustomExpectedChange: (value: string) => void;
  readonly onCustomInputChange: (value: string) => void;
  readonly onSelectIndex: (index: number) => void;
  readonly sampleIndex: number;
  readonly samples: readonly SampleTest[];
  readonly state: LocalRunState;
}): JSX.Element => (
  <div
    className={`flex flex-col gap-4 p-4 ${embedded ? "min-h-0 flex-1 overflow-auto" : ""}`.trim()}
  >
    {effectiveMode === "samples" ? (
      <SamplePreview onSelectIndex={onSelectIndex} samples={samples} selectedIndex={sampleIndex} />
    ) : (
      <CustomInputForm
        checkExpected={checkExpected}
        disabled={state.running}
        expected={customExpected}
        input={customInput}
        onCheckExpectedChange={onCheckExpectedChange}
        onExpectedChange={onCustomExpectedChange}
        onInputChange={onCustomInputChange}
      />
    )}
    <LocalRunStatus state={state} />
    <LocalRunFooterNote canRun={canRun} hasRunner={hasRunner} />
  </div>
);

const ActiveLocalRunPanel = ({
  canRun,
  className = "",
  defaultLimits,
  embedded = false,
  language,
  limits,
  loadPublishedCompilerOptions,
  manualCompilerOptions,
  runner,
  samples = EMPTY_SAMPLES,
  source,
}: LocalRunPanelProps & {
  readonly canRun: boolean;
  readonly runner: Runner | undefined;
}): JSX.Element => {
  const hasSamples = samples.length > 0;
  const [mode, setMode] = useState<RunMode>();
  const [sampleIndex, setSampleIndex] = useState(0);
  const [customInput, setCustomInput] = useState("");
  const [checkExpected, setCheckExpected] = useState(false);
  const [customExpected, setCustomExpected] = useState("");
  const execution = useLocalRunExecution(
    runner,
    JSON.stringify([language?.id ?? "", manualCompilerOptions ?? null]),
  );
  const effectiveMode: RunMode = hasSamples && mode !== "custom" ? "samples" : "custom";

  const handleRun = (): void => {
    if (language === undefined || runner === undefined) {
      return;
    }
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

  const containerClass = embedded
    ? `flex min-h-0 flex-1 flex-col ${className}`.trim()
    : `flex flex-col rounded-lg border border-rule bg-card ${className}`.trim();

  return (
    <section aria-label="Локальный запуск" className={containerClass}>
      <LocalRunToolbar
        canRun={canRun}
        effectiveMode={effectiveMode}
        hasSamples={hasSamples}
        onModeChange={setMode}
        onRun={handleRun}
        onStop={execution.stop}
        running={execution.state.running}
      />
      <LocalRunBody
        canRun={canRun}
        checkExpected={checkExpected}
        customExpected={customExpected}
        customInput={customInput}
        effectiveMode={effectiveMode}
        embedded={embedded}
        hasRunner={runner !== undefined}
        onCheckExpectedChange={setCheckExpected}
        onCustomExpectedChange={setCustomExpected}
        onCustomInputChange={setCustomInput}
        onSelectIndex={setSampleIndex}
        sampleIndex={sampleIndex}
        samples={samples}
        state={execution.state}
      />
    </section>
  );
};

/** Local browser execution panel wired to ContestApp.runner with samples, custom input, and cancellation. */
export const LocalRunPanel = (props: LocalRunPanelProps): JSX.Element | null => {
  const { runner } = useContestApp();
  const { className = "", contestRef, language, problemId, showWithoutRunner = false } = props;
  const canRun = isLanguageLocallyRunnable(runner, language);
  if (!showWithoutRunner) {
    if (runner === undefined) {
      return null;
    }
    if (!canRun) {
      return (
        <section
          aria-label="Локальный запуск"
          className={`rounded-lg border border-rule bg-card px-4 py-3 text-footnote text-muted ${className}`.trim()}
        >
          Локальный запуск недоступен для выбранного языка.
        </section>
      );
    }
  }
  const problemScope = JSON.stringify([
    contestRef?.instance.origin,
    contestRef?.instance.entryPath,
    contestRef?.contestId,
    problemId,
  ]);
  return <ActiveLocalRunPanel canRun={canRun} key={problemScope} {...props} runner={runner} />;
};
