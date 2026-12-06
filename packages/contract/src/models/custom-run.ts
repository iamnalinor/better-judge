import type { Verdict } from "./verdict.ts";

export type CustomRunResult = {
  readonly verdict: Verdict;
  readonly compilerLog?: string;
  readonly stdout?: string;
  readonly stderr?: string;
  readonly timeMs?: number;
  readonly memoryBytes?: number;
};
