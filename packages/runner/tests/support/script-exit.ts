import assert from "node:assert/strict";

import { executed } from "./verdict.ts";

type Run = Window["judge"]["run"];

async function checkNativeTraps(run: Run): Promise<void> {
  const tests = await executed(run, {
    family: "c",
    source: `#include <stdio.h>
static int recurse(int n);
static int (*volatile call)(int) = recurse;
static int recurse(int n) { return n ? 1 + call(n - 1) : 0; }
int main(void) {
    int x = getchar();
    if (x == 'e') return -1;
    if (x == 'f') return 256;
    if (x == 'g') return recurse(1000000);
    if (x == 'a') __builtin_trap();
    if (x == 'b') fputs("my diagnostic", stderr);
    if (x == 'c') return *(volatile int *)0x7ffffff0;
    volatile int zero = 0;
    return x / zero;
}`,
    tests: ["a", "b", "c", "d", "e", "f", "g"].map((input) => ({ id: input, input })),
  });
  assert.deepEqual(
    tests.map(({ verdict, stderr, diagnostic }) => [verdict, stderr, diagnostic]),
    [
      ["RT", "", { kind: "trap", message: "WebAssembly: unreachable" }],
      ["RT", "my diagnostic", undefined],
      ["RT", "", { kind: "trap", message: "WebAssembly: memory access out of bounds" }],
      ["RT", "", { kind: "trap", message: "WebAssembly: divide by zero" }],
      ["RT", "", { kind: "exit", code: 255 }],
      ["unchecked", "", undefined],
      ["RT", "", { kind: "stackOverflow" }],
    ],
  );
}

async function checkCrashOutput(run: Run): Promise<void> {
  const [exit, expectedExit, matched, mismatch] = await executed(run, {
    family: "c",
    source: '#include <stdio.h>\nint main(void){puts("before"); return 42;}',
    tests: [
      { id: "custom", input: "" },
      { id: "crash", input: "", expectCrash: true },
      { id: "match", input: "", expectCrash: true, expected: "before" },
      { id: "mismatch", input: "", expectCrash: true, expected: "after" },
    ],
  });
  assert.equal(matched?.verdict, "OK");
  assert.equal(matched.expected, "before");
  assert.equal(mismatch?.verdict, "WA");
  assert.equal(mismatch.expected, "after");
  assert.equal(mismatch.stdout, "before\n");
  assert.ok("expectCrash" in mismatch && mismatch.crashed === true);
  assert.equal(expectedExit?.verdict, "OK");
  assert.equal(expectedExit.stderr, "");
  assert.deepEqual(expectedExit.diagnostic, { kind: "exit", code: 42 });
  assert.equal(exit?.stdout, "before\n");
  assert.equal(exit.stderr, "");
  assert.deepEqual(exit.diagnostic, { kind: "exit", code: 42 });
}

export async function checkCustomFailures(run: Run): Promise<void> {
  await checkNativeTraps(run);
  const tests = [{ id: "custom", input: "" }];
  const [native] = await executed(run, {
    family: "c",
    source: '#include <stdio.h>\nint main(void){fputs("detail", stderr); return 3;}',
    tests,
  });
  // A failed custom test reports its failure instead of a neutral "unchecked".
  assert.equal(native?.verdict, "RT");
  assert.equal(native.stderr, "detail");
  await checkCrashOutput(run);
  const [allocation] = await executed(run, {
    family: "c",
    source:
      "#include <stdlib.h>\nint main(void){void *volatile p = calloc(42, 1024*1024); return !p;}",
    limits: { timeMs: 2000, memoryBytes: 41 * 1024 * 1024 },
    tests: [{ id: "crash", input: "", expectCrash: true }],
  });
  assert.equal(allocation?.verdict, "ML");
  assert.equal(allocation.stderr, "");
  assert.deepEqual(allocation.diagnostic, {
    kind: "memory",
    limit: 41 * 1024 ** 2,
    requested: 42 * 1024 ** 2,
  });
  const [small] = await executed(run, {
    family: "c",
    source: "#include <stdlib.h>\nint main(void){for(;;){void *volatile p = malloc(1024*1024);}}",
    limits: { timeMs: 2000, memoryBytes: 8 * 1024 * 1024 },
    tests,
  });
  assert.equal(small?.verdict, "ML");
  assert.equal(small.stderr, "");
  assert.deepEqual(small.diagnostic, {
    kind: "memory",
    limit: 8 * 1024 ** 2,
    requested: 1024 ** 2,
  });
  const [normal] = await executed(run, {
    family: "python",
    source: "print(42)",
    tests: [{ id: "crash", input: "", expectCrash: true, expected: "42" }],
  });
  assert.equal(normal?.verdict, "WA");
  assert.equal(normal.stdout, "42\n");
  const [python] = await executed(run, { family: "python", source: "raise MemoryError", tests });
  assert.equal(python?.verdict, "ML");
  assert.equal(python.stderr, "");
  assert.deepEqual(python.diagnostic, { kind: "memory", limit: 64 * 1024 ** 2 });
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
  assert.deepEqual(results[2]?.diagnostic, { kind: "exit", code: 2 });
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
