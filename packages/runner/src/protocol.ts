import { z } from "zod";

export const MAX_OUTPUT: number = 64 * 1024;
export const MAX_ASSET: number = 25 * 1024 * 1024;
// The native bundle is ~30 MiB compressed and ~97 MiB expanded (Clang alone is ~41 MiB).
export const MAX_COMPRESSED_BUNDLE: number = 64 * 1024 * 1024;
export const MAX_EXPANDED_ASSET: number = 64 * 1024 * 1024;
export const MAX_EXPANDED_BUNDLE: number = 128 * 1024 * 1024;
export const MAX_MANIFEST: number = 64 * 1024;
const bytes = z.instanceof(ArrayBuffer);
const bundle = z.record(z.string(), bytes);
const assetName = z.string().regex(/^\w[\w.+-]*$/u);
export const manifest: z.ZodType<Record<string, string[]>> = z.record(
  assetName,
  z.array(assetName).nonempty(),
);
export const boot: z.ZodType<{ script: ArrayBuffer }> = z.object({ script: bytes });
const program = bytes;
const flags = z.array(z.string());
export const command: z.ZodType<Command> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("load"), assets: bundle, memoryBytes: z.number().int().positive() }),
  z.object({
    kind: z.literal("compile"),
    source: z.string(),
    family: z.enum(["c", "cpp", "python"]),
    flags,
    linkMath: z.literal(true).optional(),
    memoryBytes: z.number().int().positive(),
  }),
  z.object({ kind: z.literal("test"), input: z.string(), program, source: z.string().optional() }),
]);
export const reply: z.ZodType<Reply> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ready") }),
  z.object({ kind: z.literal("oversized") }),
  z.object({ kind: z.literal("compiled"), program }),
  z.object({ kind: z.literal("ce"), log: z.string().max(MAX_OUTPUT) }),
  z.object({
    kind: z.literal("result"),
    stdout: z.string().max(MAX_OUTPUT),
    stderr: z.string().max(MAX_OUTPUT),
    status: z.enum(["ok", "RT", "ML"]),
    trap: z.string().max(MAX_OUTPUT).optional(),
    stackOverflow: z.boolean().optional(),
    exitCode: z.number().int().optional(),
    requestedBytes: z.number().positive().optional(),
    overflow: z.enum(["both", "stderr", "stdout"]).optional(),
    timeMs: z.number().nonnegative(),
  }),
  z.object({ kind: z.literal("error"), message: z.string().max(512) }),
]);
export type Assets = Record<string, ArrayBuffer>;
export type Program = ArrayBuffer;
export type Command =
  | {
      kind: "compile";
      source: string;
      family: "c" | "cpp" | "python";
      flags: string[];
      linkMath?: true | undefined;
      memoryBytes: number;
    }
  | { kind: "load"; assets: Assets; memoryBytes: number }
  | { kind: "test"; input: string; program: Program; source?: string | undefined };
export type Execution = {
  kind: "result";
  stdout: string;
  stderr: string;
  status: "ML" | "ok" | "RT";
  trap?: string | undefined;
  stackOverflow?: boolean | undefined;
  exitCode?: number | undefined;
  requestedBytes?: number | undefined;
  overflow?: "both" | "stderr" | "stdout" | undefined;
  timeMs: number;
};
export type Reply =
  | Execution
  | { kind: "ce"; log: string }
  | { kind: "compiled"; program: Program }
  | { kind: "error"; message: string }
  | { kind: "oversized" }
  | { kind: "ready" };
export const requiredAssets = {
  native: ["engine.js", "clang.wasm", "lld.wasm", "sysroot.tar", "memory.o"],
  python: ["engine.js", "pyodide.asm.wasm", "pyodide-lock.json", "python_stdlib.zip"],
} as const;
export const assetGroup = (family: string): keyof typeof requiredAssets =>
  family === "python" ? "python" : "native";
