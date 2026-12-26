import { ConsoleStdout, File, OpenFile, WASI } from "@bjorn3/browser_wasi_shim";

import type { Execution, Reply } from "../protocol.ts";

import { compileNative, loadNative, type NativeTools } from "../compile/native.ts";
import { serve } from "./dispatch.ts";
import { OutputCapture } from "./output.ts";

function isEntry(value: unknown): value is () => unknown {
  return typeof value === "function";
}
function stdin(text: string): OpenFile {
  const data = new TextEncoder().encode(text);
  return new OpenFile(new File(data, { readonly: true }));
}
// JavaScriptCore appends the minified JS call site to Wasm traps, and SpiderMonkey has words of its
// own. Keep the diagnostic independent of the embedding script and consistent with V8.
function trapMessage(message: string): string {
  const [reason = message] = message.split(" (evaluating ", 1);
  switch (reason) {
    case "Unreachable code should not be executed":
    case "unreachable executed": {
      return "unreachable";
    }
    case "Out of bounds memory access":
    case "index out of bounds": {
      return "memory access out of bounds";
    }
    case "Division by zero":
    case "integer divide by zero": {
      return "divide by zero";
    }
    default: {
      return reason;
    }
  }
}
function trapDiagnostic(error: unknown, result: Execution): string {
  if (result.status !== "RT" || result.overflow !== undefined || result.stderr !== "") {
    return result.stderr;
  }
  // V8 and JavaScriptCore throw a `RangeError` here, SpiderMonkey an `InternalError`.
  if (error instanceof Error && /call stack|too much recursion/iu.test(error.message)) {
    return "WebAssembly: переполнение стека";
  }
  return error instanceof WebAssembly.RuntimeError
    ? `WebAssembly: ${trapMessage(error.message)}`
    : "";
}
function execute(program: ArrayBuffer, input: string): Execution {
  const output = new OutputCapture();
  // The program's allocator wrappers note the limit and trap right after: a trap passes every
  // handler in the program, so a `catch` can neither hide nor mistake the judge's memory limit.
  let requestedBytes: number | undefined;

  const wasi = new WASI(
    ["main"],
    [],
    [stdin(input), new ConsoleStdout(output.stdout.write), new ConsoleStdout(output.stderr.write)],
  );
  // In this dedicated worker, async instantiation can stall between tests in WebKit.
  const instance = new WebAssembly.Instance(new WebAssembly.Module(program), {
    wasi_snapshot_preview1: wasi.wasiImport,
    better_judge: {
      memory_limit: (bytes: number) => {
        requestedBytes = bytes;
      },
    },
  });
  const { memory, _start: start } = instance.exports;
  if (!isEntry(start) || !(memory instanceof WebAssembly.Memory)) {
    throw new TypeError("Missing WASI command exports");
  }
  const before = performance.now();
  try {
    // Match the low byte observed by a Unix parent process and by the Python runner.
    const exitCode = wasi.start({ exports: { memory, _start: start } }) & 255;
    return { ...output.finish(exitCode === 0 ? "ok" : "RT", performance.now() - before), exitCode };
  } catch (error) {
    const status = requestedBytes === undefined ? "RT" : "ML";
    const result = output.finish(status, performance.now() - before);
    return { ...result, stderr: trapDiagnostic(error, result), requestedBytes };
  }
}
function startNative(): void {
  let tools: NativeTools | undefined;
  serve(async (message): Promise<Reply> => {
    if (message.kind === "load") {
      tools = await loadNative(message.assets);
      return { kind: "ready" };
    }
    if (message.kind === "compile") {
      if (tools === undefined) {
        throw new Error("Compiler is uninitialized");
      }
      return await compileNative(message, tools);
    }
    return execute(message.program, message.input);
  });
}
startNative();
