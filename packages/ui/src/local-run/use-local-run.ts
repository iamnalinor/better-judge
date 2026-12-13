import { useEffect, useRef, useState } from "react";

import {
  diagnosticErrorText,
  isProviderError,
  type LocalTest,
  redactDiagnosticSecrets,
  type RunJob,
  type Runner,
  type RunProgress,
  type RunReport,
} from "@better-judge/contract";

import { isAbortError } from "./local-run-model.ts";

export type LocalRunState = {
  readonly running: boolean;
  readonly report: null | RunReport;
  readonly submittedTests: readonly LocalTest[];
  readonly error: null | string;
  readonly cancelled: boolean;
  readonly progress?: RunProgress;
};

const INITIAL_RUN_STATE: LocalRunState = {
  running: false,
  report: null,
  submittedTests: [],
  error: null,
  cancelled: false,
};

const formatRunError = (error: unknown): string => {
  const message =
    error instanceof Error && error.message !== "" ? error.message : diagnosticErrorText(error);
  const reason =
    isProviderError(error) && error.userMessage !== undefined ? error.userMessage : message;
  return redactDiagnosticSecrets(reason ?? "Браузер не сообщил причину");
};

const buildFailureState = (
  submittedTests: readonly LocalTest[],
  error: unknown,
  isSignalAborted: boolean,
): LocalRunState => {
  if (isSignalAborted || isAbortError(error)) {
    return {
      running: false,
      report: null,
      submittedTests,
      error: null,
      cancelled: true,
    };
  }
  return {
    running: false,
    report: null,
    submittedTests,
    error: formatRunError(error),
    cancelled: false,
  };
};

type LoadPublishedOptions = (signal: AbortSignal) => Promise<string | undefined>;

const withPublishedOptions = async (
  job: RunJob,
  load: LoadPublishedOptions,
  signal: AbortSignal,
): Promise<RunJob> => {
  try {
    const published = await load(signal);
    return published === undefined ? job : { ...job, compileOptions: { published } };
  } catch (error) {
    if (isProviderError(error) && (error.kind === "offline" || error.kind === "timeout")) {
      return job;
    }
    throw error;
  }
};

const runJob = async (
  runner: Runner,
  job: RunJob,
  {
    signal,
    loadPublishedOptions,
  }: {
    readonly signal: AbortSignal;
    readonly loadPublishedOptions: LoadPublishedOptions | undefined;
  },
): Promise<RunReport> => {
  const prepared =
    loadPublishedOptions === undefined || job.compileOptions?.manual !== undefined
      ? job
      : await withPublishedOptions(job, loadPublishedOptions, signal);
  signal.throwIfAborted();
  return await runner.run(prepared, signal);
};

export type LocalRunExecution = {
  readonly state: LocalRunState;
  readonly start: (job: RunJob, loadPublishedOptions?: LoadPublishedOptions) => void;
  readonly stop: () => void;
};

/**
Manages local run execution with double-click protection, programmatic cancellation,
scope-change reset/abort (problem, language, or runner switch), and unmount abort.
*/
export const useLocalRunExecution = (
  runner: Runner | undefined,
  resetKey = "",
): LocalRunExecution => {
  const [state, setState] = useState<LocalRunState>(INITIAL_RUN_STATE);
  const [prevScope, setPrevScope] = useState({ resetKey, runner });
  const runningRef = useRef(false);
  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);

  if (prevScope.resetKey !== resetKey || prevScope.runner !== runner) {
    setPrevScope({ resetKey, runner });
    setState(INITIAL_RUN_STATE);
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
      runningRef.current = false;
    };
  }, [resetKey, runner]);

  const stop = (): void => {
    if (!runningRef.current) {
      return;
    }
    abortRef.current?.abort();
    abortRef.current = null;
    runningRef.current = false;
    setState((prev) => ({ ...prev, running: false, cancelled: true }));
  };

  const start = (job: RunJob, loadPublishedOptions?: LoadPublishedOptions): void => {
    if (runner === undefined || runningRef.current) {
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    runningRef.current = true;
    setState({ ...INITIAL_RUN_STATE, running: true, submittedTests: job.tests });

    const finish = (next: LocalRunState): void => {
      if (!mountedRef.current || abortRef.current !== controller) {
        return;
      }
      runningRef.current = false;
      abortRef.current = null;
      setState(next);
    };
    const execute = async (): Promise<void> => {
      try {
        const reportingJob: RunJob = {
          ...job,
          onProgress: (progress) => {
            if (mountedRef.current && abortRef.current === controller) {
              setState((prev) => ({ ...prev, progress }));
            }
          },
        };
        const report = await runJob(runner, reportingJob, {
          signal: controller.signal,
          loadPublishedOptions,
        });
        finish({ ...INITIAL_RUN_STATE, report, submittedTests: job.tests });
      } catch (error) {
        finish(buildFailureState(job.tests, error, controller.signal.aborted));
      }
    };

    void execute();
  };

  return { state, start, stop };
};
