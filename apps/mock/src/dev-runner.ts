import {
  type LocalTest,
  type LocalTestResult,
  providerError,
  type RunJob,
  type Runner,
  type RunReport,
} from "@better-judge/contract";

import { type DevLocalRunMode, type DevTweaksStore, sleepAbortable } from "./dev-tweaks.ts";

const evaluateAutoOutput = (source: string, input: string): string => {
  const trimmed = source.trim();
  if (trimmed.length === 0) {
    return "";
  }
  const nums = input.trim().split(/\s+/u).map(Number);
  if (nums.length >= 2 && nums.every((n) => Number.isFinite(n))) {
    const total = nums.reduce((acc, n) => acc + n, 0);
    return `${total}\n`;
  }
  return `${input.trim()}\n`;
};

const buildCrashResult = (
  shared: {
    readonly id: string;
    readonly stdout: string;
    readonly stderr: string;
    readonly timeMs?: number;
    readonly memoryBytes?: number;
  },
  test: LocalTest,
  verdict: "OK" | "RT" | "TL" | "WA",
): LocalTestResult => {
  const isCrashed = verdict === "RT";
  const isMatches =
    test.expected === undefined || shared.stdout.trimEnd() === test.expected.trimEnd();
  const outcome = isCrashed && isMatches ? "OK" : "WA";
  return {
    ...shared,
    expectCrash: true,
    ...(test.expected !== undefined && { expected: test.expected }),
    crashed: isCrashed,
    verdict: verdict === "TL" ? "TL" : outcome,
  };
};

const buildResult = (
  test: LocalTest,
  verdict: "OK" | "RT" | "TL" | "WA",
  extras: {
    readonly stdout: string;
    readonly stderr: string;
    readonly timeMs?: number;
    readonly memoryBytes?: number;
  },
): LocalTestResult => {
  const shared = {
    id: test.id,
    stdout: extras.stdout,
    stderr: extras.stderr,
    ...(extras.timeMs !== undefined && { timeMs: extras.timeMs }),
    ...(extras.memoryBytes !== undefined && { memoryBytes: extras.memoryBytes }),
  };
  if (test.expectCrash === true) {
    return buildCrashResult(shared, test, verdict);
  }
  if (test.expected === undefined) {
    return verdict === "RT" || verdict === "TL"
      ? { ...shared, verdict }
      : { ...shared, verdict: "unchecked" };
  }
  return { ...shared, expected: test.expected, verdict };
};

const runSingleTest = (
  test: LocalTest,
  source: string,
  mode: Exclude<DevLocalRunMode, "ce" | "error" | "off">,
): LocalTestResult => {
  if (mode === "tl") {
    return buildResult(test, "TL", { stdout: "", stderr: "", timeMs: 1050 });
  }
  if (mode === "rt") {
    return buildResult(test, "RT", {
      stdout: "",
      stderr: "Segmentation fault (core dumped)\n",
    });
  }
  const stdout = evaluateAutoOutput(source, test.input);
  const verdict = stdout.trimEnd() === test.expected?.trimEnd() ? "OK" : "WA";
  return buildResult(test, verdict, {
    stdout,
    stderr: "",
    timeMs: 12,
    memoryBytes: 2 * 1024 * 1024,
  });
};

const buildCompileOptionsEcho = (job: RunJob): RunReport["compileOptions"] => {
  if (job.compileOptions?.manual !== undefined) {
    return { source: "manual", text: job.compileOptions.manual, unsupported: [] };
  }
  if (job.compileOptions?.published !== undefined) {
    return { source: "published", text: job.compileOptions.published, unsupported: [] };
  }
  return undefined;
};

/** Lightweight dev-workbench Runner supporting auto, CE, TL, RT, and error modes with abort. */
export const createDevRunner = (store: DevTweaksStore): Runner => ({
  families: ["c", "cpp", "python"],
  run: async (job, signal) => {
    await sleepAbortable(250, signal);
    const mode = store.getSnapshot().localRunMode;
    if (mode === "error") {
      throw new Error("GET /bj/runner/clang.wasm — net::ERR_CONNECTION_TIMED_OUT");
    }
    if (mode === "off") {
      throw providerError({ kind: "protocol", retryable: true }, undefined, {
        notice: "runnerDisabled",
      });
    }
    const compileOptions = buildCompileOptionsEcho(job);
    if (mode === "ce") {
      return {
        kind: "compileError",
        compilerLog: "solution.c:1:1: error: expected identifier or '(' before token\n",
        approximate: false,
        ...(compileOptions !== undefined && { compileOptions }),
      };
    }
    return {
      kind: "executed",
      approximate: job.language.toolchain === undefined,
      ...(compileOptions !== undefined && { compileOptions }),
      tests: job.tests.map((test) => runSingleTest(test, job.source, mode)),
    };
  },
});
