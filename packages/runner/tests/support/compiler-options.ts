import assert from "node:assert/strict";

import { PUBLISHED } from "./published-options.ts";

const LEGACY_C = { family: "c", kind: "gcc", version: "4.4.3" } as const;
const LOOP = `#include <stdio.h>
int main(void) {
  int result = 0;
  for (int i = 0; i < 10; ++i) result += i;
  printf("%d\\n", result);
  return 0;
}`;
const expected = [{ id: "profile", input: "", expected: "45" }];

type Run = Window["judge"]["run"];

async function checkStandards(run: Run): Promise<void> {
  const baseline = await run({
    ...LEGACY_C,
    source: `#include <stdio.h>
int main(void) {
  struct { int x; } value = {.x = 1};
  printf("%d\\n", value.x);
  return 0;
}`,
    tests: [{ id: "designated", input: "", expected: "1" }],
  });
  assert.equal(
    baseline.kind,
    "executed",
    baseline.kind === "compileError" ? baseline.compilerLog : undefined,
  );
  assert.equal(baseline.tests[0]?.verdict, "OK");
  assert.equal(baseline.compileOptions, undefined);
  const onlyVersion = await run({ ...LEGACY_C, source: LOOP, tests: expected });
  assert.equal(onlyVersion.kind, "compileError");
  assert.match(onlyVersion.compilerLog, /C99|c99-extensions/u);

  const published = await run({
    ...LEGACY_C,
    source: LOOP,
    tests: expected,
    compileOptions: { published: PUBLISHED },
  });
  assert.equal(
    published.kind,
    "executed",
    published.kind === "compileError" ? published.compilerLog : undefined,
  );
  assert.equal(published.tests[0]?.verdict, "OK");
  assert.equal(published.compileOptions?.source, "published");
  assert.equal(published.compileOptions.text, PUBLISHED);
  assert.ok(published.compileOptions.unsupported.includes("-Wno-logical-op"));
}

async function checkOverrides(run: Run): Promise<void> {
  const warning = await run({
    ...LEGACY_C,
    source: "int helper(void) { }\nint main(void){return helper();}",
    tests: expected,
    compileOptions: { published: PUBLISHED },
  });
  assert.equal(warning.kind, "compileError");
  assert.match(warning.compilerLog, /non-void function does not return|return-type/u);

  const manual = "-std=gnu89";
  const override = await run({
    ...LEGACY_C,
    source: LOOP,
    tests: expected,
    compileOptions: { published: PUBLISHED, manual },
  });
  assert.equal(override.kind, "compileError");
  assert.equal(override.compileOptions?.source, "manual");
  assert.equal(override.compileOptions.text, manual);
}

export async function checkCompilerOptions(run: Run): Promise<void> {
  await checkStandards(run);
  await checkOverrides(run);
  const math = await run({
    ...LEGACY_C,
    source:
      '#include <math.h>\n#include <stdio.h>\nint main(void){double x; if(scanf("%lf", &x) != 1) return 1; printf("%.0f\\n", sqrt(x)); return 0;}',
    tests: [{ id: "math", input: "81", expected: "9" }],
    compileOptions: { published: PUBLISHED },
  });
  assert.equal(math.kind, "executed", math.kind === "compileError" ? math.compilerLog : undefined);
  assert.equal(math.tests[0]?.verdict, "OK");
  process.stdout.write("Published GNU99, manual priority, -Werror diagnostics and -lm passed\n");
}
