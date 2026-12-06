import { useEffect, useRef, useState } from "react";

import {
  isProviderError,
  type LocalTest,
  type RunJob,
  type Runner,
  type RunReport,
} from "@better-judge/contract";

import { buildRunnerCompileOptions } from "./compiler-settings.ts";

export type PublishedOptionsLoader = (signal: AbortSignal) => Promise<string | undefined>;

export type LocalRunState = {
  readonly isRunning: boolean;
  readonly isCancelled: boolean;
  readonly report: null | RunReport;
  readonly submittedTests: readonly LocalTest[];
  readonly error: null | string;
};

const INITIAL_STATE: LocalRunState = {
  isRunning: false,
  isCancelled: false,
  report: null,
  submittedTests: [],
  error: null,
};

const isAbortError = (error: unknown): boolean =>
  error instanceof Error && error.name === "AbortError";

const formatRunError = (error: unknown): string =>
  error instanceof Error && error.message.length > 0 ? error.message : String(error);

const resolvePublished = async (
  manualOverride: null | string,
  loadPublished: PublishedOptionsLoader | undefined,
  signal: AbortSignal,
): Promise<string | undefined> => {
  if (loadPublished === undefined || manualOverride !== null) {
    return undefined;
  }
  try {
    return await loadPublished(signal);
  } catch (error) {
    if (!isProviderError(error)) {
      throw error;
    }
    if (error.kind === "offline" || error.kind === "timeout") {
      return undefined;
    }
    throw error;
  }
};

const runPreparedJob = async (
  runner: Runner,
  jobBase: Omit<RunJob, "compileOptions">,
  options: {
    readonly loadPublished: PublishedOptionsLoader | undefined;
    readonly manualOverride: null | string;
    readonly signal: AbortSignal;
  },
): Promise<RunReport> => {
  const published = await resolvePublished(
    options.manualOverride,
    options.loadPublished,
    options.signal,
  );
  options.signal.throwIfAborted();
  const compileOptions = buildRunnerCompileOptions(options.manualOverride, published);
  const job: RunJob = compileOptions === undefined ? jobBase : { ...jobBase, compileOptions };
  return await runner.run(job, options.signal);
};

const buildErrorState = (
  submittedTests: readonly LocalTest[],
  error: unknown,
  isSignalAborted: boolean,
): LocalRunState => {
  const isAborted = isSignalAborted || isAbortError(error);
  return {
    isRunning: false,
    isCancelled: isAborted,
    report: null,
    submittedTests,
    error: isAborted ? null : formatRunError(error),
  };
};

export type WorkspaceLocalRunnerHandle = {
  readonly state: LocalRunState;
  readonly start: (
    jobBase: Omit<RunJob, "compileOptions">,
    manualOverride: null | string,
    loadPublished?: PublishedOptionsLoader,
  ) => void;
  readonly stop: () => void;
};

/** Executes local run jobs with lazy published-options loading, abort-on-reset, and error recovery. */
export const useWorkspaceLocalRunner = (
  runner: Runner | undefined,
  resetKey: string,
  onReport?: (report: RunReport) => void,
): WorkspaceLocalRunnerHandle => {
  const [record, setRecord] = useState<{
    readonly resetKey: string;
    readonly state: LocalRunState;
  }>({ resetKey, state: INITIAL_STATE });
  const abortRef = useRef<AbortController | null>(null);
  const state = record.resetKey === resetKey ? record.state : INITIAL_STATE;

  useEffect(
    () => () => {
      abortRef.current?.abort();
      abortRef.current = null;
    },
    [resetKey, runner],
  );

  const stop = (): void => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRecord({ resetKey, state: { ...state, isRunning: false, isCancelled: true } });
  };

  const start: WorkspaceLocalRunnerHandle["start"] = (jobBase, manualOverride, loadPublished) => {
    if (runner === undefined || state.isRunning) {
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setRecord({
      resetKey,
      state: {
        isRunning: true,
        isCancelled: false,
        report: null,
        submittedTests: jobBase.tests,
        error: null,
      },
    });

    const execute = async (): Promise<void> => {
      try {
        const report = await runPreparedJob(runner, jobBase, {
          loadPublished,
          manualOverride,
          signal: controller.signal,
        });
        if (abortRef.current !== controller) {
          return;
        }
        abortRef.current = null;
        onReport?.(report);
        setRecord({
          resetKey,
          state: {
            isRunning: false,
            isCancelled: false,
            report,
            submittedTests: jobBase.tests,
            error: null,
          },
        });
      } catch (error) {
        if (abortRef.current !== controller) {
          return;
        }
        abortRef.current = null;
        setRecord({
          resetKey,
          state: buildErrorState(jobBase.tests, error, controller.signal.aborted),
        });
      }
    };

    void execute();
  };

  return { state, start, stop };
};
