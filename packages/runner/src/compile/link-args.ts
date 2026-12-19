import type { Command } from "../protocol.ts";
import type { LinearMemory } from "./linear-memory.ts";

const LIB = "/lib/wasm32-wasi";
export const RESOURCE = "/lib/clang/20";
export const OBJECT = "main.o";
const allocators = ["malloc", "calloc", "realloc", "aligned_alloc"];
type Compilation = Extract<Command, { kind: "compile" }>;

export function linkerArgs(job: Compilation, memory: LinearMemory): string[] {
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
    ...(job.family === "cpp" ? ["-lc++", "-lc++abi", "-lunwind", "-lwasi-emulated-pthread"] : []),
    // wasi-libc formats `long double` (`%Lf`) only with this library; the judge's glibc always does.
    "-lc-printscan-long-double",
    "-lc",
    ...(job.linkMath === true ? ["-lm"] : []),
    `${RESOURCE}/lib/wasm32-unknown-wasi/libclang_rt.builtins.a`,
    "-o",
    "main.wasm",
  ];
}
