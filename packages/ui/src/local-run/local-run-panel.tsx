import { type JSX, type Ref, useLayoutEffect, useState } from "react";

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
import { useMessages } from "../i18n/messages.ts";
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
  readonly onRunningChange?: (isRunning: boolean) => void;
  readonly workspaceControls?: Ref<WorkspaceRunControls>;
  readonly workspaceDraftKey?: string;
};

type RunMode = LocalRunMode;

const EMPTY_SAMPLES: readonly SampleTest[] = [];

const buildRunTests = (params: {
  readonly effectiveMode: RunMode;
  readonly samples: readonly SampleTest[];
  readonly customInput: string;
  readonly customExpected: string;
}): readonly LocalTest[] =>
  params.effectiveMode === "samples"
    ? buildSampleTests(params.samples)
    : [
        buildCustomTest(
          params.customInput,
          params.customExpected.trim().length === 0 ? undefined : params.customExpected,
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
  const m = useMessages();
  let text = m.approximation;
  if (!canRun) {
    text = hasRunner ? m.unsupportedLanguage : m.runnerUnavailable;
  }
  return <p className="m-0 border-t border-rule pt-3 text-caption text-faint">{text}</p>;
};

const LocalRunBody = ({
  canRun,
  customExpected,
  customInput,
  effectiveMode,
  embedded,
  hasRunner,
  onCustomExpectedChange,
  onCustomInputChange,
  onSelectIndex,
  sampleIndex,
  samples,
  state,
}: {
  readonly canRun: boolean;
  readonly customExpected: string;
  readonly customInput: string;
  readonly effectiveMode: RunMode;
  readonly embedded: boolean;
  readonly hasRunner: boolean;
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
        disabled={state.running}
        expected={customExpected}
        input={customInput}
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
  const m = useMessages();
  const hasSamples = samples.length > 0;
  const [mode, setMode] = useState<RunMode>();
  const [sampleIndex, setSampleIndex] = useState(0);
  const [customInput, setCustomInput] = useState("");
  const [customExpected, setCustomExpected] = useState("");
  const effectiveMode: RunMode = hasSamples && mode !== "custom" ? "samples" : "custom";

  const handleRun = (): void => {
    startTests(buildRunTests({ effectiveMode, samples, customInput, customExpected }));
  };

  return (
    <section aria-label={m.localRun} className={containerClass}>
      <LocalRunToolbar
        canRun={canRun}
        effectiveMode={effectiveMode}
        hasSamples={hasSamples}
        onModeChange={setMode}
        onRun={handleRun}
        running={execution.state.running}
      />
      <LocalRunBody
        canRun={canRun}
        customExpected={customExpected}
        customInput={customInput}
        effectiveMode={effectiveMode}
        embedded={embedded}
        hasRunner={hasRunner}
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
  onRunningChange,
  runner,
  samples = EMPTY_SAMPLES,
  source,
  workspaceControls,
  workspaceDraftKey,
}: LocalRunPanelProps & {
  readonly canRun: boolean;
  readonly runner: Runner | undefined;
}): JSX.Element => {
  const m = useMessages();
  const execution = useLocalRunExecution(
    runner,
    JSON.stringify([language?.id ?? "", manualCompilerOptions ?? null]),
  );

  useLayoutEffect(() => {
    onRunningChange?.(execution.state.running);
    return () => {
      onRunningChange?.(false);
    };
  }, [execution.state.running, onRunningChange]);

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
    <section aria-label={m.localRun} className={containerClass}>
      <WorkspaceRunTabs
        canRun={canRun}
        controls={workspaceControls}
        draftKey={workspaceDraftKey}
        onRun={startTests}
        onStop={execution.stop}
        result={<WorkspaceRunResult canRun={canRun} state={execution.state} />}
        running={execution.state.running}
        samples={samples}
        tones={testTones(execution.state)}
      />
    </section>
  );
};

const problemScopeKey = (
  app: ReturnType<typeof useContestApp>,
  { contestRef, problemId, workspaceDraftKey }: LocalRunPanelProps,
): string =>
  JSON.stringify([
    contestRef?.instance.origin,
    contestRef?.instance.entryPath,
    contestRef?.contestId,
    contestRef === undefined ? undefined : app.getSessionUser(contestRef)?.id,
    contestRef === undefined ? undefined : app.getLogoutEpoch(contestRef),
    workspaceDraftKey,
    problemId,
  ]);

/** Local browser execution panel wired to ContestApp.runner with samples, custom input, and cancellation. */
export const LocalRunPanel = (props: LocalRunPanelProps): JSX.Element | null => {
  const m = useMessages();
  const app = useContestApp();
  const { runner } = app;
  const { className = "", language, showWithoutRunner = false } = props;
  const canRun = isLanguageLocallyRunnable(runner, language);
  if (!showWithoutRunner) {
    if (runner === undefined) {
      return null;
    }
    if (!canRun) {
      return (
        <section
          aria-label={m.localRun}
          className={`rounded-lg border border-rule bg-card px-4 py-3 text-footnote text-muted ${className}`.trim()}
        >
          {m.unsupportedLanguage}
        </section>
      );
    }
  }
  return (
    <ActiveLocalRunPanel
      canRun={canRun}
      key={problemScopeKey(app, props)}
      {...props}
      runner={runner}
    />
  );
};
