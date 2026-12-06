import {
  isProviderError,
  type LanguageFamily,
  type LocalTest,
  type LocalTestResult,
  type Logger,
  providerError,
  type RunJob,
  type Runner,
  type RunReport,
} from "@better-judge/contract";

import type { Execution, Program } from "./protocol.ts";

import { compareOutput } from "./check/compare.ts";
import { compileProfile } from "./compile/profile.ts";
import { abortError, TestTimeout, withWatchdog } from "./limits/watchdog.ts";
import { FamilySlot } from "./pool/worker-pool.ts";

export type LocalRunner = Runner & {
  readonly preload: (family: LanguageFamily, signal?: AbortSignal) => Promise<void>;
  readonly dispose: () => void;
};
type Options = { assetsBaseUrl: string | URL; logger?: Logger };
type Context = { logger: Logger | undefined; slot: FamilySlot; signal: AbortSignal; job: RunJob };
const DEFAULT_MEMORY = 64 * 1024 * 1024;
function result(
  test: LocalTest,
  execution: Omit<Execution, "status"> & { status: "TL" | Execution["status"] },
): LocalTestResult {
  const { stdout, stderr, timeMs, status } = execution;
  const detail = {
    id: test.id,
    stdout,
    stderr: status === "output" ? `${stderr.slice(0, 65_000)}\nOutput limit exceeded` : stderr,
    timeMs,
  };
  if (test.expected === undefined) {
    return { ...detail, verdict: "unchecked" };
  }
  if (status === "ok") {
    return { ...detail, expected: test.expected, verdict: compareOutput(stdout, test.expected) };
  }
  const verdict = status === "output" ? "RT" : status;
  return { ...detail, expected: test.expected, verdict };
}
async function runTest(
  context: Context,
  program: Program,
  test: LocalTest,
): Promise<LocalTestResult> {
  const { slot, job, signal } = context;
  const worker = await slot.prepare(job.limits.memoryBytes, signal);
  const start = performance.now();
  context.logger?.debug("test");
  try {
    const output = await withWatchdog(
      { stage: "test", timeMs: job.limits.timeMs },
      signal,
      async (deadline) =>
        await worker.request({ kind: "test", program, input: test.input }, deadline),
    );
    if (output.kind !== "result") {
      throw new Error("Invalid test response");
    }
    if (output.status === "ML" || job.language.toolchain?.family === "python") {
      slot.reset();
    }
    return result(test, output);
  } catch (error) {
    if (!(error instanceof TestTimeout)) {
      throw error;
    }
    slot.reset();
    return result(test, {
      kind: "result",
      status: "TL",
      stdout: "",
      stderr: "Time limit exceeded",
      timeMs: performance.now() - start,
    });
  }
}
async function compileJob(context: Context, profile: ReturnType<typeof compileProfile>) {
  const { slot, signal, job } = context;
  const worker = await slot.prepare(job.limits.memoryBytes, signal);
  context.logger?.debug("compile");
  const start = performance.now();
  const compilation = await withWatchdog(
    { stage: "compile" },
    signal,
    async (deadline) =>
      await worker.request(
        {
          kind: "compile",
          family: profile.family,
          flags: profile.flags,
          source: job.source,
          memoryBytes: job.limits.memoryBytes,
        },
        deadline,
      ),
  );
  context.logger?.debug("compiled", { compileMs: performance.now() - start });
  if (profile.family === "python") {
    slot.reset();
  }
  return compilation;
}
async function execute(
  context: Context,
  profile: ReturnType<typeof compileProfile>,
): Promise<RunReport> {
  const { job, slot } = context;
  const compilation = await compileJob(context, profile);
  const { approximate } = profile;
  if (compilation.kind === "ce") {
    return { kind: "compileError", compilerLog: compilation.log, approximate };
  }
  if (compilation.kind === "oversized") {
    slot.reset();
    return {
      kind: "executed",
      approximate,
      tests: job.tests.map((test) =>
        result(test, {
          kind: "result",
          status: "ML",
          stdout: "",
          stderr: "Program exceeds linear memory limit",
          timeMs: 0,
        }),
      ),
    };
  }
  if (compilation.kind !== "compiled") {
    throw new Error("Invalid compiler response");
  }
  const tests: LocalTestResult[] = [];
  for (const test of job.tests) {
    tests.push(await runTest(context, compilation.program, test));
  }
  return { kind: "executed", tests, approximate };
}
function assetDirectory(url: string | URL): URL {
  const base = new URL(url, document.baseURI);
  if (!base.pathname.endsWith("/")) {
    base.pathname += "/";
  }
  return base;
}
export function createRunner(options: Options): LocalRunner {
  const base = assetDirectory(options.assetsBaseUrl);
  const lifetime = new AbortController();
  const slots = new Map<LanguageFamily, FamilySlot>();
  async function use<T>(
    family: LanguageFamily,
    caller: AbortSignal | undefined,
    work: (slot: FamilySlot, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const signal =
      caller === undefined ? lifetime.signal : AbortSignal.any([lifetime.signal, caller]);
    const slot = slots.get(family) ?? new FamilySlot(base, family);
    slots.set(family, slot);
    try {
      return await slot.exclusive(signal, async () => await work(slot, signal));
    } catch (error) {
      if (signal.aborted) {
        throw abortError();
      }
      options.logger?.warn("Local runner failed", { family });
      if (isProviderError(error)) {
        throw error;
      }
      throw providerError({ kind: "protocol", retryable: true }, error, {
        reason: "runner-infrastructure",
      });
    }
  }
  return {
    families: ["c", "cpp", "python"],
    preload: async (family, signal) => {
      await use(family, signal, async (slot, active) => {
        await slot.prepare(DEFAULT_MEMORY, active);
      });
    },
    run: async (job, signal) => {
      if (job.language.toolchain === undefined) {
        throw providerError({ kind: "protocol", retryable: false }, undefined, {
          reason: "unsupported-language",
        });
      }
      const profile = compileProfile(job.language.toolchain);
      return await use(
        profile.family,
        signal,
        async (slot, active) =>
          await execute({ slot, signal: active, job, logger: options.logger }, profile),
      );
    },
    dispose: () => {
      lifetime.abort();
      for (const slot of slots.values()) {
        slot.dispose();
      }
      slots.clear();
    },
  };
}
