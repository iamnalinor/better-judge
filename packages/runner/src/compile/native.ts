import { setUpSysroot } from "browsercc";
import clang from "browsercc/dist/clang.js";
import lld from "browsercc/dist/lld.js";

import { type Assets, type Command, MAX_OUTPUT, type Reply } from "../protocol.ts";
import { linearMemory } from "./linear-memory.ts";
import { linkerArgs, OBJECT, RESOURCE } from "./link-args.ts";
import { linkWithRecovery } from "./link-with-recovery.ts";

// The driver adds the target features for `-fwasm-exceptions`; in `-cc1` mode they are passed here.
// The C++ runtime is built with threads and exceptions; the libc is single-threaded wasi-libc, whose
// thread creation functions live behind `_WASI_EMULATED_PTHREAD` and a library of failing stubs.
const cppRuntimeFlags = [
  "-target-feature",
  "+exception-handling",
  "-target-feature",
  "+multivalue",
  "-target-feature",
  "+reference-types",
  "-fcxx-exceptions",
  "-fexceptions",
  "-exception-model=wasm",
  "-mllvm",
  "-wasm-enable-eh",
  "-mllvm",
  "-wasm-use-legacy-eh=false",
  "-D_WASI_EMULATED_PTHREAD",
];
type Compilation = Extract<Command, { kind: "compile" }>;
export type NativeTools = {
  clang: WebAssembly.Module;
  lld: WebAssembly.Module;
  sysroot: ArrayBuffer;
  monitor: ArrayBuffer;
};
export async function loadNative(assets: Assets): Promise<NativeTools> {
  const compiler = await WebAssembly.compile(requiredAsset(assets, "clang.wasm"));
  const linker = await WebAssembly.compile(requiredAsset(assets, "lld.wasm"));
  return {
    clang: compiler,
    lld: linker,
    sysroot: requiredAsset(assets, "sysroot.tar"),
    monitor: requiredAsset(assets, "memory.o"),
  };
}
async function prepare(
  factory: typeof clang,
  tools: NativeTools,
  settings: { name: "clang" | "lld"; log: (text: string) => void },
) {
  const module = await factory({
    thisProgram: factory === lld ? "wasm-ld" : "clang",
    instantiateWasm: (imports, ready) => {
      const wasm = tools[settings.name];
      ready(new WebAssembly.Instance(wasm, imports), wasm);
    },
    locateFile: (file) => file,
    print: settings.log,
    printErr: settings.log,
  });
  setUpSysroot(module, tools.sysroot);
  return module;
}
function requiredAsset(assets: Assets, name: string): ArrayBuffer {
  const data = assets[name];
  if (data === undefined) {
    throw new Error(`Missing engine asset ${name}`);
  }
  return data;
}
function clangArgs(job: Compilation): string[] {
  const isCpp = job.family === "cpp";
  const includes = [
    ...(isCpp ? ["/include/c++/v1"] : []),
    `${RESOURCE}/include`,
    "/include/wasm32-wasi",
    "/include",
  ];
  return [
    "-cc1",
    "-triple",
    "wasm32-unknown-wasi",
    "-emit-obj",
    "-O2",
    "-resource-dir",
    RESOURCE,
    ...includes.flatMap((p) => ["-internal-isystem", p]),
    "-fgnuc-version=4.2.1",
    "-ferror-limit",
    "10",
    ...(isCpp ? cppRuntimeFlags : []),
    ...job.flags,
    "-x",
    isCpp ? "c++" : "c",
    "main",
    "-o",
    OBJECT,
  ];
}
function createLogBuffer() {
  let text = "";
  return {
    record: (line: string) => {
      text += `${line}\n`.slice(0, MAX_OUTPUT - text.length);
    },
    read: () => text,
  };
}

async function linkOnce(
  job: Compilation,
  tools: NativeTools,
  objectBytes: Uint8Array,
): Promise<Reply> {
  const lldLog = createLogBuffer();
  const linker = await prepare(lld, tools, { name: "lld", log: lldLog.record });
  linker.FS.writeFile(OBJECT, objectBytes);
  linker.FS.writeFile("memory.o", new Uint8Array(tools.monitor));
  const memory = linearMemory(job.memoryBytes);
  if (memory.maximum === 0) {
    return { kind: "oversized" };
  }
  if (linker.callMain(linkerArgs(job, memory)) !== 0) {
    const linkerOutput = lldLog.read();
    return linkerOutput.includes("maximum memory too small")
      ? { kind: "oversized" }
      : { kind: "ce", log: linkerOutput };
  }
  return { kind: "compiled", program: new Uint8Array(linker.FS.readFile("main.wasm")).buffer };
}

export async function compileNative(job: Compilation, tools: NativeTools): Promise<Reply> {
  const clangLog = createLogBuffer();
  const compiler = await prepare(clang, tools, { name: "clang", log: clangLog.record });
  compiler.FS.writeFile("main", job.source);
  if (compiler.callMain(clangArgs(job)) !== 0) {
    return { kind: "ce", log: clangLog.read() };
  }
  const object = compiler.FS.readFile(OBJECT);
  return await linkWithRecovery(async () => await linkOnce(job, tools, object));
}
