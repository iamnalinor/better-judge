import assert from "node:assert/strict";

import type { LanguageFamily } from "@better-judge/contract";

const outputSource = {
  native: `#include <stdio.h>
#include <string.h>
int main(void) {
  char stream[7];
  int count;
  if (scanf("%6s %d", stream, &count) != 2) return 1;
  FILE *dest = strcmp(stream, "stdout") == 0 ? stdout : stderr;
  for (int i = 0; i < count; ++i) fputc('x', dest);
  return 0;
}`,
  python: `import sys
stream, count = input().split()
getattr(sys, stream).write("x" * int(count))
`,
};
export async function checkOutputLimits(
  run: Window["judge"]["run"],
  family: LanguageFamily,
): Promise<void> {
  const limit = 64 * 1024;
  const source = family === "python" ? outputSource.python : outputSource.native;
  for (const stream of ["stdout", "stderr"] as const) {
    const expected = stream === "stdout" ? "x".repeat(limit) : "";
    const report = await run({
      family,
      source,
      tests: [
        { id: "exact", input: `${stream} ${limit}`, expected },
        { id: "over", input: `${stream} ${limit + 1}`, expected },
        { id: "ungraded", input: `${stream} ${limit + 1}` },
      ],
    });
    assert.equal(report.kind, "executed");
    const [atLimit, overLimit, ungraded] = report.tests;
    assert.equal(atLimit?.verdict, "OK", `${family} ${stream} at limit`);
    assert.equal(atLimit[stream].length, limit);
    assert.doesNotMatch(atLimit.stderr, /Превышен лимит/u);
    assert.equal(overLimit?.verdict, "RT", `${family} ${stream} over limit`);
    const heading = `Превышен лимит на ${stream} (64 КБ)`;
    assert.ok(
      overLimit.stderr.startsWith(heading),
      `${family} ${stream} diagnostic (${JSON.stringify(overLimit.stderr.slice(0, 170))}, ${overLimit.stdout.length} stdout chars)`,
    );
    assert.ok(new TextEncoder().encode(overLimit.stderr).length <= limit);
    if (stream === "stdout") {
      assert.equal(overLimit.stderr, heading);
      assert.equal(overLimit.stdout.length, limit);
    } else {
      assert.ok(overLimit.stderr.endsWith("xxx"));
    }
    assert.equal(ungraded?.verdict, "RT");
    assert.ok(ungraded.stderr.startsWith(heading));
  }
  process.stdout.write(
    `${family}: stdout/stderr 64 KiB boundary, RT and ungraded diagnostics passed\n`,
  );
}
