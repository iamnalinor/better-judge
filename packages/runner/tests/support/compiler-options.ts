import assert from "node:assert/strict";

import { PUBLISHED } from "./published-options.ts";
import { executed } from "./verdict.ts";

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
    source: `#if __STDC_VERSION__ != 199901L || defined(__STRICT_ANSI__)
#error Expected GNU99
#endif
${LOOP}`,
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
  assert.deepEqual(published.compileOptions.unsupported, [
    "-Winit-self",
    "-Wno-logical-op",
    "-Wold-style-declaration",
    "-Wold-style-definition",
    "-Wmissing-parameter-type",
    "-Wnested-externs",
  ]);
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

async function checkSwitchDefault(run: Run): Promise<void> {
  const job = {
    ...LEGACY_C,
    source: `#include <stdio.h>
int main(void) {
  unsigned n = 1;
  switch (n) {
    case 1: puts("45"); break;
  }
  return 0;
}`,
    tests: expected,
  };
  const withoutWarning = await run({
    ...job,
    compileOptions: { published: PUBLISHED.replace(" -Wswitch-default", "") },
  });
  assert.equal(withoutWarning.kind, "executed");
  assert.equal(withoutWarning.tests[0]?.verdict, "OK");

  const withWarning = await run({
    ...job,
    compileOptions: { published: PUBLISHED },
  });
  assert.equal(withWarning.kind, "compileError");
  assert.match(
    withWarning.compilerLog,
    /error: 'switch' missing 'default' label.*-Wswitch-default/u,
  );
}

async function checkLegacyUnusedVariables(run: Run): Promise<void> {
  const job = {
    ...LEGACY_C,
    source: "int main(void){int n; n=1; return 0;}",
    tests: [{ id: "unused-variable", input: "", expected: "" }],
    compileOptions: { published: PUBLISHED },
  };
  const assigned = await run(job);
  assert.equal(
    assigned.kind,
    "executed",
    assigned.kind === "compileError" ? assigned.compilerLog : undefined,
  );
  assert.equal(assigned.tests[0]?.verdict, "OK");

  const untouched = await run({ ...job, source: "int main(void){int n; return 0;}" });
  assert.equal(untouched.kind, "compileError");
  assert.match(untouched.compilerLog, /-Wunused-variable/u);

  const manual = await run({
    ...job,
    compileOptions: { ...job.compileOptions, manual: PUBLISHED },
  });
  assert.equal(manual.kind, "compileError");
  assert.match(manual.compilerLog, /-Wunused-but-set-variable/u);
}

async function checkModernDowngrades(run: Run): Promise<void> {
  const cases = [
    {
      family: "c",
      kind: "gcc",
      source: LOOP,
      compileOptions: { published: "-std=gnu89" },
      diagnostic: /C99|gcc-compat/u,
    },
    {
      family: "cpp",
      kind: "g++",
      source: "int main() { auto value = 0; return value; }",
      compileOptions: { published: "-std=gnu++17", manual: "-std=gnu++98" },
      diagnostic: /c\+\+11-extensions/u,
    },
  ] as const;
  for (const { diagnostic, ...job } of cases) {
    const report = await run({ ...job, version: "12.2.0", tests: expected });
    assert.equal(report.kind, "compileError");
    assert.match(report.compilerLog, diagnostic);
    assert.deepEqual(report.compileOptions?.unsupported, []);
  }
}

async function checkLongDouble(run: Run): Promise<void> {
  const source = '#include <stdio.h>\nint main(void) { printf("%.2Lf", 1.25L); return 0; }';
  for (const family of ["c", "cpp"] as const) {
    const [test] = await executed(run, {
      family,
      source,
      tests: [{ id: `${family}-long-double`, input: "", expected: "1.25" }],
    });
    assert.equal(test?.verdict, "OK", JSON.stringify(test));
    assert.equal(test.stdout, "1.25");
  }
}

export async function checkCompilerOptions(run: Run): Promise<void> {
  await checkLongDouble(run);
  await checkStandards(run);
  await checkOverrides(run);
  await checkSwitchDefault(run);
  await checkLegacyUnusedVariables(run);
  await checkModernDowngrades(run);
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
