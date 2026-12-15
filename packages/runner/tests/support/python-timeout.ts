import assert from "node:assert/strict";

import { executed } from "./verdict.ts";

export async function checkPythonTimeout(run: Window["judge"]["run"]): Promise<void> {
  const [timeout, recovered] = await executed(run, {
    family: "python",
    source: 'if input() == "loop":\n    while True: pass\nprint(__file__)',
    tests: [
      { id: "timeout", input: "loop", expected: "" },
      { id: "recovery", input: "next", expected: "main.py" },
    ],
    limits: { memoryBytes: 64 * 1024 * 1024, timeMs: 500 },
  });
  assert.equal(timeout?.verdict, "TL");
  assert.equal(timeout.stderr, "");
  assert.equal(recovered?.verdict, "OK");
}
