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
class MemoryLimit extends Error {}
async function execute(program: ArrayBuffer, input: string): Promise<Execution> {
  const output = new OutputCapture();
  const wasi = new WASI(
    ["main"],
    [],
    [stdin(input), new ConsoleStdout(output.stdout.write), new ConsoleStdout(output.stderr.write)],
  );
  const { instance } = await WebAssembly.instantiate(program, {
    wasi_snapshot_preview1: wasi.wasiImport,
    better_judge: {
      memory_limit: () => {
        throw new MemoryLimit();
      },
    },
  });
  const { memory, _start: start } = instance.exports;
  if (!isEntry(start) || !(memory instanceof WebAssembly.Memory)) {
    throw new TypeError("Missing WASI command exports");
  }
  let status: Execution["status"] = "ok";
  const before = performance.now();
  try {
    if (wasi.start({ exports: { memory, _start: start } }) !== 0) {
      status = "RT";
    }
  } catch (error) {
    status = error instanceof MemoryLimit ? "ML" : "RT";
  }
  return output.finish(status, performance.now() - before);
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
