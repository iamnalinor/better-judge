import type { LocalTestResult } from "@better-judge/contract";

import type { LocalRunState } from "./use-local-run.ts";

export type TestTone = "bad" | "none" | "ok";

const toneOf = (verdict: LocalTestResult["verdict"]): TestTone => {
  if (verdict === "OK") {
    return "ok";
  }
  return verdict === "unchecked" ? "none" : "bad";
};

/** Tint of each test chip after a run: passed, failed, or run without an expected output. */
export const testTones = (state: LocalRunState): ReadonlyMap<string, TestTone> =>
  new Map(
    state.report?.kind === "executed"
      ? state.report.tests.map((test): [string, TestTone] => [test.id, toneOf(test.verdict)])
      : [],
  );
