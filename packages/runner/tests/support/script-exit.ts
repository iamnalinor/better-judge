import assert from "node:assert/strict";

import { executed } from "./verdict.ts";

type Run = Window["judge"]["run"];

export async function checkCustomFailures(run: Run): Promise<void> {
  const tests = [{ id: "custom", input: "" }];
  const [native] = await executed(run, {
    family: "c",
    source: '#include <stdio.h>\nint main(void){fputs("detail", stderr); return 3;}',
    tests,
  });
  // A failed custom test reports its failure instead of a neutral "unchecked".
  assert.equal(native?.verdict, "RT");
  assert.match(native.stderr, /RT[\s\S]*detail/u);
  const [python] = await executed(run, { family: "python", source: "raise MemoryError", tests });
  assert.equal(python?.verdict, "ML");
  assert.match(python.stderr, /ML/u);
}

export async function checkPythonShutdown(run: Run): Promise<void> {
  const results = await executed(run, {
    family: "python",
    source: `import atexit, sys
atexit.register(print, "first")
atexit.register(print, "second")
codes = {"None": None, "2": 2, "0.0": 0.0, "False": False, "256": 256, "large": 2**63}
choice = input()
if choice != "return":
    sys.exit(codes[choice])`,
    tests: ["return", "None", "2", "0.0", "False", "256", "large"].map((input) => ({
      id: input,
      input,
      expected: "second\nfirst\n",
    })),
  });
  assert.deepEqual(
    results.map(({ verdict, stdout, stderr }) => [verdict, stdout, stderr]),
    [
      ["OK", "second\nfirst\n", ""],
      ["OK", "second\nfirst\n", ""],
      ["RT", "second\nfirst\n", ""],
      ["RT", "second\nfirst\n", "0.0\n"],
      ["OK", "second\nfirst\n", ""],
      ["OK", "second\nfirst\n", ""],
      ["RT", "second\nfirst\n", "OverflowError: Python int too large to convert to C long\n"],
    ],
  );
}
