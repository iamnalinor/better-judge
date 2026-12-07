import { type JSX, type Ref, useState } from "react";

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
import { LocalRunStatus, WorkspaceRunResult } from "./local-run-status.tsx";
import { testTones } from "./local-run-tones.ts";
import { type LocalRunState, useLocalRunExecution } from "./use-local-run.ts";
import { type WorkspaceRunControls, WorkspaceRunTabs } from "./workspace-run-tabs.tsx";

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
  readonly workspaceControls?: Ref<WorkspaceRunControls>;
  readonly workspaceDraftKey?: string;
};

type RunMode = LocalRunMode;

const EMPTY_SAMPLES: readonly SampleTest[] = [];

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

type Execution = ReturnType<typeof useLocalRunExecution>;

const StandaloneLocalRun = ({
  canRun,
  containerClass,
  embedded,
  execution,
  hasRunner,
  samples,
  startTests,
}: {
  readonly canRun: boolean;
  readonly containerClass: string;
  readonly embedded: boolean;
  readonly execution: Execution;
  readonly hasRunner: boolean;
  readonly samples: readonly SampleTest[];
  readonly startTests: (tests: readonly LocalTest[]) => void;
}): JSX.Element => {
  const hasSamples = samples.length > 0;
  const [mode, setMode] = useState<RunMode>();
  const [sampleIndex, setSampleIndex] = useState(0);
  const [customInput, setCustomInput] = useState("");
  const [checkExpected, setCheckExpected] = useState(false);
  const [customExpected, setCustomExpected] = useState("");
  const effectiveMode: RunMode = hasSamples && mode !== "custom" ? "samples" : "custom";

  const handleRun = (): void => {
    startTests(
      buildRunTests({ effectiveMode, samples, customInput, checkExpected, customExpected }),
    );
  };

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
        hasRunner={hasRunner}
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
  workspaceControls,
  workspaceDraftKey,
}: LocalRunPanelProps & {
  readonly canRun: boolean;
  readonly runner: Runner | undefined;
}): JSX.Element => {
  const execution = useLocalRunExecution(
    runner,
    JSON.stringify([language?.id ?? "", manualCompilerOptions ?? null]),
  );

  const startTests = (tests: readonly LocalTest[]): void => {
    if (language === undefined || runner === undefined) {
      return;
    }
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

  return workspaceControls === undefined ? (
    <StandaloneLocalRun
      canRun={canRun}
      containerClass={containerClass}
      embedded={embedded}
      execution={execution}
      hasRunner={runner !== undefined}
      samples={samples}
      startTests={startTests}
    />
  ) : (
    <section aria-label="Локальный запуск" className={containerClass}>
      <WorkspaceRunTabs
        canRun={canRun}
        controls={workspaceControls}
        draftKey={workspaceDraftKey}
        key={workspaceDraftKey}
        onRun={startTests}
        result={<WorkspaceRunResult canRun={canRun} execution={execution} />}
        running={execution.state.running}
        samples={samples}
        tones={testTones(execution.state)}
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
