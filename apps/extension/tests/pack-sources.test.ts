import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const PACK_SCRIPT = path.join(REPO_ROOT, "apps/extension/scripts/pack-sources.sh");
const PINNED_ARCHIVE = "wasi-sysroot-33.0+m.tar.gz";

const runPack = (args: readonly string[], env: Record<string, string> = {}) =>
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- Invokes the local shell script directly without shell interpolation.
  spawnSync("bash", [PACK_SCRIPT, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });

describe("pack-sources.sh", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const makeTemp = () => {
    const dir = mkdtempSync(path.join(tmpdir(), "bj-pack-sources-"));
    dirs.push(dir);
    return dir;
  };

  test("rejects an output path without .zip extension", () => {
    const dir = makeTemp();
    const result = runPack([path.join(dir, "sources.tar")]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(".zip");
  });

  test("refuses to overwrite a symlink and leaves its target intact", () => {
    const dir = makeTemp();
    const target = path.join(dir, "real.zip");
    const link = path.join(dir, "link.zip");
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test temp dir.
    writeFileSync(target, "keep-me");
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test temp dir.
    symlinkSync(target, link);
    const result = runPack([link]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("symlink");
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test temp dir.
    expect(readFileSync(target, "utf8")).toBe("keep-me");
  });

  test("refuses to write inside repository internals", () => {
    const result = runPack([path.join(REPO_ROOT, ".git/sources.zip")]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("repository internals");
  });

  test("keeps a previous archive intact when the pinned wasi-sdk is missing or corrupted", () => {
    const dir = makeTemp();
    const cache = path.join(dir, "cache");
    const output = path.join(dir, "previous.zip");
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test temp dir.
    writeFileSync(output, "previous-good-archive");

    const missing = runPack([output], { WASI_SDK_CACHE: cache });
    expect(missing.status).not.toBe(0);
    expect(missing.stderr).toContain(PINNED_ARCHIVE);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test temp dir.
    expect(readFileSync(output, "utf8")).toBe("previous-good-archive");

    // A corrupted file under the exact pinned name must also fail without clobbering output.
    const cacheDir = makeTemp();
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test temp dir.
    writeFileSync(path.join(cacheDir, PINNED_ARCHIVE), "not-the-official-archive");
    const corrupted = runPack([output], { WASI_SDK_CACHE: cacheDir });
    expect(corrupted.status).not.toBe(0);
    expect(corrupted.stderr).toContain("SHA-256 mismatch");
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test temp dir.
    expect(readFileSync(output, "utf8")).toBe("previous-good-archive");
  });

  test("explicitly excludes non-build directories from its git archive allowlist", () => {
    const script = readFileSync(PACK_SCRIPT, "utf8");
    expect(script).toContain("git archive --format=zip");
    for (const excluded of [".github", "docker/", "docs/", "spikes/"]) {
      expect(script).not.toContain(excluded);
    }
    for (const required of [
      "bun.lock",
      "tsconfig.json",
      "apps/extension/SOURCES.md",
      "apps/extension/public",
      "packages/runner/bin",
    ]) {
      expect(script).toContain(required);
    }
  });
});
