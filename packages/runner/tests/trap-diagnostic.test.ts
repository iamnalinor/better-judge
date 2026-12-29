import { expect, test } from "vitest";

import type { Execution } from "../src/protocol.ts";

import { trapDiagnostic } from "../src/engine/trap-diagnostic.ts";

const result: Execution = { kind: "result", status: "RT", stdout: "", stderr: "", timeMs: 1 };

test.each([
  ["integer overflow", "divide result unrepresentable"],
  ["indirect call to null", "null function or function signature mismatch"],
  ["indirect call signature mismatch", "null function or function signature mismatch"],
  ["Division by zero (evaluating a())", "divide by zero"],
  ["unreachable executed", "unreachable"],
  ["index out of bounds", "memory access out of bounds"],
  ["remainder by zero", "remainder by zero"],
])("normalizes the trap %s", (message, reason) => {
  expect(trapDiagnostic(new WebAssembly.RuntimeError(message), result)).toEqual({
    trap: `WebAssembly: ${reason}`,
  });
});

test("keeps the original diagnostic unless the program already wrote one", () => {
  expect(trapDiagnostic(new Error("too much recursion"), result)).toEqual({ stackOverflow: true });
  expect(trapDiagnostic(new Error("failed"), result)).toEqual({ trap: "failed" });
  expect(trapDiagnostic(new Error("failed"), { ...result, stderr: "program" })).toEqual({});
  expect(trapDiagnostic(new Error("failed"), { ...result, status: "ML" })).toEqual({});
});
