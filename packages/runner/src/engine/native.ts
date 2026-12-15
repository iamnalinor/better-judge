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
function trapDiagnostic(error: unknown, result: Execution): string {
  if (result.status !== "RT" || result.overflow !== undefined || result.stderr !== "") {
    return result.stderr;
  }
  if (error instanceof RangeError && /call stack/iu.test(error.message)) {
    return "WebAssembly: переполнение стека";
  }
  return error instanceof WebAssembly.RuntimeError ? `WebAssembly: ${error.message}` : "";
}
async function execute(program: ArrayBuffer, input: string): Promise<Execution> {
  const output = new OutputCapture();
  // The program's allocator wrappers note the limit and trap right after: a trap passes every
  // handler in the program, so a `catch` can neither hide nor mistake the judge's memory limit.
  let requestedBytes: number | undefined;

  const wasi = new WASI(
    ["main"],
    [],
    [stdin(input), new ConsoleStdout(output.stdout.write), new ConsoleStdout(output.stderr.write)],
  );
  const { instance } = await WebAssembly.instantiate(program, {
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
    return await execute(message.program, message.input);
  });
}
startNative();
