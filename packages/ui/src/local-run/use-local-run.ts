import { useEffect, useRef, useState } from "react";

import type { LocalTest, RunJob, Runner, RunReport } from "@better-judge/contract";

import { isAbortError } from "./local-run-model.ts";

export type LocalRunState = {
  readonly running: boolean;
  readonly report: null | RunReport;
  readonly submittedTests: readonly LocalTest[];
  readonly error: null | string;
};

const INITIAL_RUN_STATE: LocalRunState = {
  running: false,
  report: null,
  submittedTests: [],
  error: null,
};

const formatRunError = (error: unknown): string =>
  error instanceof Error && error.message.length > 0 ? error.message : String(error);

export type LocalRunExecution = {
  readonly state: LocalRunState;
  readonly start: (job: RunJob) => void;
  readonly stop: () => void;
};

/** Manages local run execution with double-click protection, Stop cancellation, and unmount abort. */
export const useLocalRunExecution = (runner: Runner | undefined): LocalRunExecution => {
  const [state, setState] = useState<LocalRunState>(INITIAL_RUN_STATE);
  const runningRef = useRef(false);
  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
      runningRef.current = false;
    };
  }, []);

  const stop = (): void => {
    abortRef.current?.abort();
    abortRef.current = null;
    runningRef.current = false;
    setState((prev) => ({ ...prev, running: false }));
  };

  const start = (job: RunJob): void => {
    if (runner === undefined || runningRef.current) {
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    runningRef.current = true;
    setState({ running: true, report: null, submittedTests: job.tests, error: null });

    const execute = async (): Promise<void> => {
      try {
        const report = await runner.run(job, controller.signal);
        if (!mountedRef.current || controller.signal.aborted) {
          return;
        }
        runningRef.current = false;
        abortRef.current = null;
        setState({ running: false, report, submittedTests: job.tests, error: null });
      } catch (error) {
        if (!mountedRef.current || controller.signal.aborted || isAbortError(error)) {
          return;
        }
        runningRef.current = false;
        abortRef.current = null;
        setState({
          running: false,
          report: null,
          submittedTests: job.tests,
          error: formatRunError(error),
        });
      }
    };

    void execute();
  };

  return { state, start, stop };
};
