import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { languageId, summarizeLocalRun } from "@better-judge/contract";
import { compareOutput, compileProfile, createRunner, withWatchdog } from "@better-judge/runner";

import { publish } from "../bin/publish.ts";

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
describe("job limits", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it.each([0, -1, 0.5, NaN])(
    "rejects memoryBytes=%s before loading assets",
    async (memoryBytes) => {
      vi.stubGlobal("document", { baseURI: "https://example.test/" });
      const fetcher = vi.fn().mockRejectedValue(new Error("Unexpected request"));
      vi.stubGlobal("fetch", fetcher);
      const runner = createRunner({ assetsBaseUrl: "/assets" });
      await expect(
        runner.run({
          language: {
            id: languageId("c"),
            name: "C",
            shortName: "c",
            toolchain: { family: "c", kind: "gcc" },
          },
          limits: { memoryBytes, timeMs: 1000 },
          source: "",
          tests: [],
        }),
      ).rejects.toMatchObject({
        kind: "protocol",
        retryable: false,
        message: "protocol (memoryBytes-must-be-a-positive-integer)",
      });
      expect(fetcher).not.toHaveBeenCalled();
      runner.dispose();
    },
  );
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
function copyAssets(dir: string): void {
  execFileSync(
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- Vitest runs under Node and invokes the workspace Bun CLI from the test environment.
    "bun",
    [path.join(import.meta.dirname, "../bin/copy-assets.ts"), "copy-assets", dir],
    { stdio: "pipe" },
  );
}
it("preserves the previous bundle and unrelated files when a destination conflicts", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "better-judge-conflict-"));
  try {
    const files = ["sandbox.html", "native.json", "other.txt"];
    for (const name of files) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- The test controls the temporary directory and filenames.
      await writeFile(path.join(dir, name), "previous");
    }
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The test controls the temporary directory and filenames.
    await mkdir(path.join(dir, "python.json"));
    expect(() => {
      copyAssets(dir);
    }).toThrow();
    for (const name of files) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- The test controls the temporary directory and filenames.
      expect(await readFile(path.join(dir, name), "utf8")).toBe("previous");
    }
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The test controls the temporary directory and filenames.
    expect(await readdir(dir)).toEqual(expect.arrayContaining([...files, "python.json"]));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 180_000);

it("rolls back replaced and new chunks if publishing a manifest fails", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "better-judge-rollback-"));
  const old = path.join(dir, "old.gz");
  const manifest = path.join(dir, "native.json");
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The test controls the temporary directory and filenames.
    await writeFile(old, "previous");
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The test controls the temporary directory and filenames.
    await writeFile(manifest, "previous");
    await expect(
      publish(dir, async (staging) => {
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- The test writes only to the generated staging directory.
        await writeFile(path.join(staging, "old.gz"), "replacement");
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- The test writes only to the generated staging directory.
        await writeFile(path.join(staging, "new.gz"), "new");
        // A directory cannot replace a regular file, even when running as root.
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- The test writes only to the generated staging directory.
        await mkdir(path.join(staging, "native.json"));
      }),
    ).rejects.toThrow();
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The test controls the temporary directory and filenames.
    expect(await readFile(old, "utf8")).toBe("previous");
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The test controls the temporary directory and filenames.
    expect(await readFile(manifest, "utf8")).toBe("previous");
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The test controls the temporary directory.
    const entries = await readdir(dir);
    expect(entries).toHaveLength(2);
    expect(entries).toEqual(expect.arrayContaining(["native.json", "old.gz"]));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// The first run on a machine downloads the wasi-sdk archive for the C++ runtime.
it("copies deployable files under the preview limit", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "better-judge-assets-"));
  try {
    copyAssets(dir);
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
