import { useEffect, useRef, useState } from "react";

import type { LocalTest, RunJob, Runner, RunReport } from "@better-judge/contract";

import { isAbortError } from "./local-run-model.ts";

export type LocalRunState = {
  readonly running: boolean;
  readonly report: null | RunReport;
  readonly submittedTests: readonly LocalTest[];
  readonly error: null | string;
  readonly cancelled: boolean;
};

const INITIAL_RUN_STATE: LocalRunState = {
  running: false,
  report: null,
  submittedTests: [],
  error: null,
  cancelled: false,
};

const formatRunError = (error: unknown): string =>
  error instanceof Error && error.message.length > 0 ? error.message : String(error);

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

export type LocalRunExecution = {
  readonly state: LocalRunState;
  readonly start: (job: RunJob) => void;
  readonly stop: () => void;
};

type ExecutionScope = {
  readonly resetKey: string;
  readonly runner: Runner | undefined;
};

const reconcileScopeState = (
  prev: LocalRunState,
  prevScope: ExecutionScope,
  nextScope: ExecutionScope,
): LocalRunState => {
  if (prevScope.resetKey !== nextScope.resetKey) {
    return INITIAL_RUN_STATE;
  }
  return prev.running ? { ...prev, running: false, cancelled: true } : prev;
};

/**
Manages local run execution with double-click protection, Stop cancellation,
scope-change reset/abort (problem, language, or runner switch), and unmount abort.
*/
export const useLocalRunExecution = (
  runner: Runner | undefined,
  resetKey = "",
): LocalRunExecution => {
  const [state, setState] = useState<LocalRunState>(INITIAL_RUN_STATE);
  const [prevScope, setPrevScope] = useState<ExecutionScope>({ resetKey, runner });
  const runningRef = useRef(false);
  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);

  if (prevScope.resetKey !== resetKey || prevScope.runner !== runner) {
    const nextScope: ExecutionScope = { resetKey, runner };
    setPrevScope(nextScope);
    setState((prev) => reconcileScopeState(prev, prevScope, nextScope));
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

  const start = (job: RunJob): void => {
    if (runner === undefined || runningRef.current) {
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    runningRef.current = true;
    setState({
      running: true,
      report: null,
      submittedTests: job.tests,
      error: null,
      cancelled: false,
    });

    const execute = async (): Promise<void> => {
      try {
        const report = await runner.run(job, controller.signal);
        if (!mountedRef.current || abortRef.current !== controller) {
          return;
        }
        runningRef.current = false;
        abortRef.current = null;
        setState({
          running: false,
          report,
          submittedTests: job.tests,
          error: null,
          cancelled: false,
        });
      } catch (error) {
        if (!mountedRef.current || abortRef.current !== controller) {
          return;
        }
        runningRef.current = false;
        abortRef.current = null;
        setState(buildFailureState(job.tests, error, controller.signal.aborted));
      }
    };

    void execute();
  };

  return { state, start, stop };
};
