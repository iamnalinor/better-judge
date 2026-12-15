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

import { compareOutput } from "./check/compare.ts";
import { type CompilePlan, resolveCompileOptions } from "./compile/options.ts";
import { abortError, TestTimeout, withWatchdog } from "./limits/watchdog.ts";
import { FamilySlot } from "./pool/worker-pool.ts";
import { type Execution, MAX_OUTPUT, type Program } from "./protocol.ts";

export type LocalRunner = Runner & {
  readonly preload: (family: LanguageFamily, signal?: AbortSignal) => Promise<void>;
  readonly dispose: () => void;
};
type Options = { assetsBaseUrl: string | URL; logger?: Logger };
type Context = { logger: Logger | undefined; slot: FamilySlot; signal: AbortSignal; job: RunJob };
const DEFAULT_MEMORY = 64 * 1024 * 1024;
function formatOutputOverflow(overflow: NonNullable<Execution["overflow"]>): string {
  const stream = overflow === "both" ? "stdout и stderr" : overflow;
  return `Превышен лимит вывода локального запуска.\n${MAX_OUTPUT / 1024} КиБ на поток · ${stream}.`;
}

function formatBytes(bytes: number): string {
  for (const [scale, unit] of [
    [1024 ** 3, "ГБ"],
    [1024 ** 2, "МБ"],
    [1024, "КБ"],
  ] as const) {
    if (bytes >= scale) {
      return `${(bytes / scale).toLocaleString("ru-RU", { maximumFractionDigits: 2 })} ${unit}`;
    }
  }
  return `${String(bytes)} байт`;
}

type TestExecution = Omit<Execution, "status"> & { status: "TL" | Execution["status"] };

function failureText(execution: TestExecution, memoryBytes: number): string {
  const { status, stderr, requestedBytes, exitCode } = execution;
  if (stderr.length > 0) {
    return stderr;
  }
  if (status === "RT") {
    return exitCode === undefined
      ? "Ошибка выполнения"
      : `Программа завершилась с кодом ${String(exitCode)}`;
  }
  if (status === "ML") {
    const limit = formatBytes(memoryBytes);
    if (requestedBytes === undefined) {
      return `Превышен лимит памяти в ${limit}`;
    }
    const size = formatBytes(requestedBytes);
    return requestedBytes > memoryBytes
      ? `Запрошено ${size} при лимите в ${limit}`
      : `Не удалось выделить ещё ${size} при лимите в ${limit}`;
  }
  return stderr;
}

function prependDiagnostic(stderr: string, diagnostic: string): string {
  const note = `${diagnostic}\n\n`;
  const encoder = new TextEncoder();
  const buffer = new Uint8Array(MAX_OUTPUT - encoder.encode(note).length);
  const { written } = encoder.encodeInto(stderr, buffer);
  return note + new TextDecoder().decode(buffer.subarray(0, written));
}

function crashVerdict(
  execution: TestExecution,
  expected?: string,
): "ML" | "OK" | "RT" | "TL" | "WA" {
  if (execution.overflow !== undefined) {
    return "RT";
  }
  if (execution.status === "RT") {
    return expected === undefined ? "OK" : compareOutput(execution.stdout, expected);
  }
  return execution.status === "ok" ? "WA" : execution.status;
}

function result(test: LocalTest, memoryBytes: number, execution: TestExecution): LocalTestResult {
  const { overflow, stdout, stderr, timeMs, status } = execution;
  const isUngraded = test.expected === undefined;
  const detail = {
    id: test.id,
    stdout,
    stderr:
      overflow === undefined
        ? failureText(execution, memoryBytes)
        : prependDiagnostic(stderr, formatOutputOverflow(overflow)),
    timeMs,
  };
  if (test.expectCrash === true) {
    return {
      ...detail,
      expectCrash: true,
      ...(test.expected !== undefined && { expected: test.expected }),
      crashed: status === "RT" && overflow === undefined,
      verdict: crashVerdict(execution, test.expected),
    };
  }
  if (isUngraded) {
    return status === "ok" ? { ...detail, verdict: "unchecked" } : { ...detail, verdict: status };
  }
  if (status === "ok") {
    return { ...detail, expected: test.expected, verdict: compareOutput(stdout, test.expected) };
  }
  return { ...detail, expected: test.expected, verdict: status };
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
        await worker.request(
          {
            kind: "test",
            program,
            input: test.input,
            ...(job.language.toolchain?.family === "python" && { source: job.source }),
          },
          deadline,
        ),
    );
    if (output.kind !== "result") {
      throw new Error("Invalid test response");
    }
    if (output.status === "ML" || job.language.toolchain?.family === "python") {
      slot.reset();
    }
    return result(test, job.limits.memoryBytes, output);
  } catch (error) {
    if (!(error instanceof TestTimeout)) {
      throw error;
    }
    slot.reset();
    return result(test, job.limits.memoryBytes, {
      kind: "result",
      status: "TL",
      stdout: "",
      stderr: "Превышен лимит времени (TL).",
      timeMs: performance.now() - start,
    });
  }
}
async function compileJob(context: Context, profile: CompilePlan) {
  const { slot, signal, job } = context;
  const worker = await slot.prepare(job.limits.memoryBytes, signal);
  job.onProgress?.({ phase: "compile" });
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
          ...(profile.linkMath === true && { linkMath: true }),
          source: job.source,
          memoryBytes: job.limits.memoryBytes,
        },
        deadline,
      ),
  );
  context.logger?.debug("compiled", { compileMs: performance.now() - start });
  return compilation;
}
async function execute(context: Context, profile: CompilePlan): Promise<RunReport> {
  const { job, slot } = context;
  const compilation = await compileJob(context, profile);
  const metadata = {
    approximate: profile.approximate,
    ...(profile.options !== undefined && { compileOptions: profile.options }),
  };
  if (compilation.kind === "ce") {
    return { kind: "compileError", compilerLog: compilation.log, ...metadata };
  }
  if (compilation.kind === "oversized") {
    slot.reset();
    return {
      kind: "executed",
      ...metadata,
      tests: job.tests.map((test) =>
        result(test, job.limits.memoryBytes, {
          kind: "result",
          status: "ML",
          stdout: "",
          stderr: "",
          timeMs: 0,
        }),
      ),
    };
  }
  if (compilation.kind !== "compiled") {
    throw new Error("Invalid compiler response");
  }
  const tests: LocalTestResult[] = [];
  for (const [offset, test] of job.tests.entries()) {
    job.onProgress?.({ phase: "test", index: offset + 1, total: job.tests.length });
    tests.push(await runTest(context, compilation.program, test));
  }
  return { kind: "executed", tests, ...metadata };
}
function assetDirectory(url: string | URL): URL {
  const base = new URL(url, document.baseURI);
  if (!base.pathname.endsWith("/")) {
    base.pathname += "/";
  }
  return base;
}
function planJob(job: RunJob): CompilePlan {
  if (job.language.toolchain === undefined) {
    throw providerError({ kind: "protocol", retryable: false }, undefined, {
      reason: "unsupported-language",
    });
  }
  if (!Number.isSafeInteger(job.limits.memoryBytes) || job.limits.memoryBytes <= 0) {
    throw providerError({ kind: "protocol", retryable: false }, undefined, {
      reason: "memoryBytes-must-be-a-positive-integer",
    });
  }
  if (
    !Number.isFinite(job.limits.timeMs) ||
    job.limits.timeMs <= 0 ||
    job.limits.timeMs > 300_000
  ) {
    throw providerError({ kind: "protocol", retryable: false }, undefined, {
      reason: "timeMs-must-be-a-positive-number",
    });
  }
  return resolveCompileOptions(job.language.toolchain, job.compileOptions);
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
      const profile = planJob(job);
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
