import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { summarizeLocalRun } from "@better-judge/contract";
import { compareOutput, compileProfile, withWatchdog } from "@better-judge/runner";

describe("contest toolchains", () => {
  it("selects the legacy GNU mode for C++ and C", () => {
    const compiler = { kind: "gcc", version: "4.4.3" };
    expect(compileProfile({ ...compiler, family: "cpp" })).toEqual({
      family: "cpp",
      flags: ["-std=gnu++98", "-Werror=c++11-extensions", "-Wno-c++11-long-long"],
      approximate: false,
    });
    expect(compileProfile({ ...compiler, family: "c" }).flags).toEqual([
      "-std=gnu89",
      "-Werror=gcc-compat",
    ]);
  });
  it("marks unmapped native and Python versions approximate", () => {
    for (const family of ["cpp", "c", "python"] as const) {
      expect(compileProfile({ family, kind: "unknown" }).approximate).toBe(true);
    }
    expect(
      compileProfile({ family: "python", kind: "CPython", version: "3.12.7" }).approximate,
    ).toBe(false);
  });
});
describe("output checker", () => {
  it.each([
    ["a\r\nb  ", " a b\n", "OK"],
    [" a b", "ab", "WA"],
    [" \n", "", "OK"],
    ["x", "", "WA"],
    ["", undefined, "unchecked"],
  ] as const)("compares %j with %j", (actual, expected, verdict) => {
    expect(compareOutput(actual, expected)).toBe(verdict);
  });
  it("keeps an empty oracle in the pass count", () => {
    const base = { stdout: "", stderr: "" };
    expect(
      summarizeLocalRun({
        kind: "executed",
        approximate: false,
        tests: [
          { ...base, id: "empty", expected: "", verdict: "OK" },
          { ...base, id: "custom", verdict: "unchecked" },
          { ...base, id: "wrong", expected: "1", verdict: "WA" },
        ],
      }),
    ).toEqual({ kind: "partial", passed: 1, total: 2, failures: [{ id: "wrong", reason: "WA" }] });
  });
});
describe("phase deadlines", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it.each([
    [{ stage: "load" }, 120_000],
    [{ stage: "compile" }, 60_000],
    [{ stage: "test", timeMs: 10 }, 30],
  ] as const)("expires %j independently", async (budget, ms) => {
    vi.useFakeTimers();
    const signal = new AbortController().signal;
    const work = vi.fn(async () => {
      await new Promise<void>(() => undefined);
    });
    const operation = withWatchdog(budget, signal, work);
    const rejected = (async () => {
      await expect(operation).rejects.toThrow(
        budget.stage === "test" ? "Test timed out" : "timeout",
      );
    })();
    await vi.advanceTimersByTimeAsync(ms - 1);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await rejected;
    expect(vi.getTimerCount()).toBe(0);
  });
  it("aborts pending work before its deadline", async () => {
    const controller = new AbortController();
    const operation = withWatchdog({ stage: "compile" }, controller.signal, async () => {
      await new Promise<void>(() => undefined);
    });
    controller.abort("caller reason");
    await expect(operation).rejects.toMatchObject({ name: "AbortError" });
  });
});
// The first run on a machine downloads the wasi-sdk archive for the C++ runtime.
it("copies deployable files under the preview limit", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "better-judge-assets-"));
  try {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- Vitest runs under Node and invokes the workspace Bun CLI from the test environment.
    execFileSync("bun", [
      path.join(import.meta.dirname, "../bin/copy-assets.ts"),
      "copy-assets",
      dir,
    ]);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The test reads files inside its generated asset directory.
    const files = await readdir(dir);
    expect(files).toEqual(expect.arrayContaining(["sandbox.html", "python.json", "native.json"]));
    for (const name of files) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- The test reads files inside its generated asset directory.
      expect((await stat(path.join(dir, name))).size).toBeLessThanOrEqual(25 * 1024 * 1024);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 180_000);
