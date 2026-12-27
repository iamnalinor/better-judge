import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";

import { pruneRunner } from "../scripts/prune-runner.ts";

test("prunes stale chunks only once both manifests are ready", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "better-judge-assets-"));
  const write = (file: string, contents = "") => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test fixture in a new temporary directory.
    writeFileSync(path.join(directory, file), contents);
  };
  try {
    const current = ["native.gz", "python.1.gz", "python.2.gz", "sandbox.html"];
    for (const file of [...current, "old.gz"]) {
      write(file);
    }
    write("native.json", JSON.stringify({ engine: ["native.gz"] }));
    expect(() => pruneRunner(directory)).toThrow();
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Own temporary directory.
    expect(readdirSync(directory)).toContain("old.gz");
    write("python.json", JSON.stringify({ engine: ["python.1.gz", "python.2.gz"] }));
    pruneRunner(directory);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Own temporary directory.
    const files = readdirSync(directory);
    expect(new Set(files)).toEqual(new Set([...current, "native.json", "python.json"]));
  } finally {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Own temporary directory.
    rmSync(directory, { recursive: true, force: true });
  }
});
