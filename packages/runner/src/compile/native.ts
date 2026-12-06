import { setUpSysroot } from "browsercc";
import clang from "browsercc/dist/clang.js";
import lld from "browsercc/dist/lld.js";

import { type Assets, type Command, MAX_OUTPUT, type Reply } from "../protocol.ts";
import { type LinearMemory, linearMemory } from "./linear-memory.ts";

const LIB = "/lib/wasm32-wasi";
const RESOURCE = "/lib/clang/20";
const OBJECT = "main.o";
const allocators = ["malloc", "calloc", "realloc", "aligned_alloc"];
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
    ...job.flags,
    "-x",
    isCpp ? "c++" : "c",
    "main",
    "-o",
    OBJECT,
  ];
}
function linkerArgs(job: Compilation, memory: LinearMemory): string[] {
  return [
    "-m",
    "wasm32",
    `-L${LIB}`,
    `${LIB}/crt1-command.o`,
    OBJECT,
    "memory.o",
    ...allocators.map((name) => `--wrap=${name}`),
    `--max-memory=${String(memory.maximum)}`,
    "-z",
    `stack-size=${String(memory.stackBytes)}`,
    ...(job.family === "cpp" ? ["-lc++", "-lc++abi"] : []),
    "-lc",
    ...(job.linkMath === true ? ["-lm"] : []),
    `${RESOURCE}/lib/wasm32-unknown-wasi/libclang_rt.builtins.a`,
    "-o",
    "main.wasm",
  ];
}
export async function compileNative(job: Compilation, tools: NativeTools): Promise<Reply> {
  let log = "";
  const record = (line: string) => {
    log += `${line}\n`.slice(0, MAX_OUTPUT - log.length);
  };
  const compiler = await prepare(clang, tools, { name: "clang", log: record });
  compiler.FS.writeFile("main", job.source);
  if (compiler.callMain(clangArgs(job)) !== 0) {
    return { kind: "ce", log };
  }
  const linker = await prepare(lld, tools, { name: "lld", log: record });
  linker.FS.writeFile(OBJECT, compiler.FS.readFile(OBJECT));
  linker.FS.writeFile("memory.o", new Uint8Array(tools.monitor));
  const memory = linearMemory(job.memoryBytes);
  if (memory.maximum === 0) {
    return { kind: "oversized" };
  }
  if (linker.callMain(linkerArgs(job, memory)) !== 0) {
    return log.includes("maximum memory too small") ? { kind: "oversized" } : { kind: "ce", log };
  }
  return { kind: "compiled", program: new Uint8Array(linker.FS.readFile("main.wasm")).buffer };
}
