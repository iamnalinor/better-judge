import assert from "node:assert/strict";

const LEGACY_C = { family: "c", kind: "gcc", version: "4.4.3" } as const;
const PUBLISHED =
  "-O2 -Wall -Werror -Wformat-security -Wignored-qualifiers -Winit-self -Wswitch-default -Wfloat-equal -Wpointer-arith -Wtype-limits -Wempty-body -Wno-logical-op -Wstrict-prototypes -Wold-style-declaration -Wold-style-definition -Wmissing-parameter-type -Wmissing-field-initializers -Wnested-externs -Wno-pointer-sign -Wno-unused-result -std=gnu99 -lm";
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
    source: LOOP.replace("  for (int i", "  int i;\n  for (i"),
    tests: expected,
  });
  assert.equal(baseline.kind, "executed");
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

  const manual = "-std=gnu89 -Wall -Werror";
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
