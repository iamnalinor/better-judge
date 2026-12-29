import { useEffect, useRef, useState } from "react";

import {
  diagnosticErrorText,
  isProviderError,
  type LocalTest,
  providerFailureForUi,
  redactDiagnosticSecrets,
  type RunJob,
  type Runner,
  type RunProgress,
  type RunReport,
} from "@better-judge/contract";

import { formatNotice, localizeDiagnostic } from "../app/safe-error.ts";
import { type Messages, ru } from "../i18n/messages.ts";
import { isAbortError } from "./local-run-model.ts";

export type LocalRunState = {
  readonly running: boolean;
  readonly report: null | RunReport;
  readonly submittedTests: readonly LocalTest[];
  readonly error: Error | null;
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

export const formatRunError = (error: unknown, m: Messages = ru): string => {
  const message =
    error instanceof Error && error.message !== "" ? error.message : diagnosticErrorText(error);
  const reason =
    isProviderError(error) && error.notice !== undefined
      ? [
          formatNotice(error.notice, m),
          error.uiDiagnostic === undefined ? "" : ` (${error.uiDiagnostic})`,
        ].join("")
      : message;
  return localizeDiagnostic(redactDiagnosticSecrets(reason ?? m.noReason), m);
};

const safeRunError = (error: unknown): Error => {
  if (isProviderError(error)) {
    return providerFailureForUi(error);
  }
  const text = error instanceof Error ? error.message : diagnosticErrorText(error);
  return new Error(redactDiagnosticSecrets(text ?? ""));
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
    error: safeRunError(error),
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
    if (signal.aborted || isAbortError(error)) {
      throw error;
    }
    return job;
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
  readonly stop: () => boolean;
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
    };
  }, [resetKey, runner]);

  const stop: LocalRunExecution["stop"] = () => {
    if (abortRef.current === null) {
      return false;
    }
    abortRef.current.abort();
    abortRef.current = null;
    setState((prev) => ({ ...prev, running: false, cancelled: true }));
    return true;
  };

  const start = (job: RunJob, loadPublishedOptions?: LoadPublishedOptions): void => {
    if (runner === undefined || abortRef.current !== null) {
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ ...INITIAL_RUN_STATE, running: true, submittedTests: job.tests });

    const finish = (next: LocalRunState): void => {
      if (!mountedRef.current || abortRef.current !== controller) {
        return;
      }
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
