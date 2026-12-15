import type { loadPyodide, PyodideInterface } from "pyodide";

import { type Assets, type Execution, MAX_OUTPUT, type Reply } from "../protocol.ts";
import { serve } from "./dispatch.ts";
import { OutputCapture } from "./output.ts";

declare const loadPyodideRuntime: typeof loadPyodide;
declare function configurePythonMemory(memory: WebAssembly.Memory): void;
const PAGE = 65_536;
const BOOT_PAGES = 320;
async function initialize(assets: Assets, limit: number): Promise<PyodideInterface> {
  // CPython's fixed startup heap is separate from the task allocation allowance.
  const memory = new WebAssembly.Memory({
    initial: BOOT_PAGES,
    maximum: Math.min(65_536, BOOT_PAGES + Math.floor(limit / PAGE)),
  });
  configurePythonMemory(memory);
  const nativeFetch = globalThis.fetch;
  const base = "https://runner.invalid/";
  // eslint-disable-next-line unicorn/no-global-object-property-assignment, @typescript-eslint/require-await -- The pinned loader resolves its boot files via the worker fetch binding.
  globalThis.fetch = async (request) => {
    const url = new URL(request instanceof Request ? request.url : request);
    const buffer = assets[url.pathname.slice(1)];
    if (buffer === undefined || url.origin !== "https://runner.invalid") {
      throw new Error("Unknown interpreter asset");
    }
    return new Response(buffer, {
      headers: {
        "Content-Type": url.pathname.endsWith(".wasm")
          ? "application/wasm"
          : "application/octet-stream",
      },
    });
  };
  try {
    return await loadPyodideRuntime({ indexURL: base });
  } finally {
    // eslint-disable-next-line unicorn/no-global-object-property-assignment -- Restore the CSP-governed native fetch before running Python.
    globalThis.fetch = nativeFetch;
  }
}
const EXECUTE = `
def __bj_run():
    import atexit, sys, traceback, marshal, types
    run_exitfuncs = atexit._run_exitfuncs
    original_main = sys.modules["__main__"]
    script = types.ModuleType("__main__")
    script.__file__ = "main.py"
    sys.argv = [script.__file__]
    sys.modules["__main__"] = script
    try:
        with open("main.code", "rb") as file:
            code = marshal.load(file)
        exec(code, script.__dict__)
    except MemoryError:
        return "ML"
    except SystemExit as exc:
        code = exc.code
        if code is None:
            return "ok"
        if issubclass(type(code), int):
            code = int.__index__(code)
            # Match the Linux judge: CPython converts to long, and POSIX keeps the low byte.
            if not -(1 << 63) <= code < (1 << 63):
                print("OverflowError: Python int too large to convert to C long", file=sys.stderr)
                return "RT"
            return code & 255
        print(code, file=sys.stderr)
        return "RT"
    except BaseException as exc:
        traceback.print_exception(type(exc), exc, exc.__traceback__.tb_next)
        return "RT"
    finally:
        try:
            run_exitfuncs()
        finally:
            sys.modules["__main__"] = original_main
            sys.stdout.flush()
            sys.stderr.flush()
    return "ok"
__bj_run()
`;
function setPythonInput(py: PyodideInterface, input: string): void {
  const bytes = new TextEncoder().encode(input);
  let offset = 0;
  py.setStdin({
    read: (buffer) => {
      const chunk = bytes.subarray(offset, offset + buffer.length);
      buffer.set(chunk);
      offset += chunk.length;
      return chunk.length;
    },
  });
}
async function runPython(
  py: PyodideInterface,
  program: ArrayBuffer,
  input: string,
): Promise<Execution> {
  const output = new OutputCapture();
  setPythonInput(py, input);
  py.setStdout({ write: output.stdout.write });
  // Pyodide turns a rejected stdout write into an OSError traceback. Keep only prior diagnostics.
  py.setStderr({
    write: (data) => (output.stdout.overflow ? data.length : output.stderr.write(data)),
  });
  py.FS.writeFile("main.code", new Uint8Array(program));
  const before = performance.now();

  let status: Execution["status"] = "ok";
  try {
    const verdict: unknown = await py.runPythonAsync(EXECUTE);
    if (typeof verdict === "number" && verdict !== 0) {
      return { ...output.finish("RT", performance.now() - before), exitCode: verdict };
    }
    if (verdict === "RT" || verdict === "ML") {
      status = verdict;
    }
  } catch (error) {
    status = error instanceof Error && error.message.includes("MemoryError") ? "ML" : "RT";
  }
  return output.finish(status, performance.now() - before);
}
function startPython(): void {
  let py: PyodideInterface | undefined;
  serve(async (message): Promise<Reply> => {
    if (message.kind === "load") {
      py = await initialize(message.assets, message.memoryBytes);
      return { kind: "ready" };
    }
    if (py === undefined) {
      throw new Error("Interpreter is uninitialized");
    }
    if (message.source === undefined) {
      throw new Error("Missing Python source");
    }
    py.FS.writeFile("main.py", message.source);
    if (message.kind === "compile") {
      try {
        py.runPython(
          'import marshal\nwith open("main.code","wb") as file:\n    marshal.dump(compile(open("main.py",encoding="utf-8").read(),"main.py","exec"),file)',
        );
        return { kind: "compiled", program: new Uint8Array(py.FS.readFile("main.code")).buffer };
      } catch (error) {
        return { kind: "ce", log: String(error).slice(0, MAX_OUTPUT) };
      }
    }
    return await runPython(py, message.program, message.input);
  });
}
startPython();
