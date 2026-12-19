import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { type LanguageFamily, languageId, type RunProgress } from "@better-judge/contract";

import { loadAssets } from "../src/pool/assets.ts";
import { createRunner } from "../src/runner.ts";

vi.mock(import("../src/pool/assets.ts"), () => ({
  loadFrame: vi.fn().mockResolvedValue("<html></html>"),
  loadAssets: vi.fn(),
}));

const HANG = "hang";
const starts = vi.hoisted(() => ({ count: 0 }));

vi.mock(import("../src/pool/sandbox.ts"), () => ({
  Sandbox: class {
    #closed = false;
    memoryBytes = 0;
    get isClosed(): boolean {
      return this.#closed;
    }
    async start(): Promise<void> {
      starts.count += 1;
      await Promise.resolve();
    }
    async load(_assets: unknown, memoryBytes: number): Promise<void> {
      this.memoryBytes = memoryBytes;
      await Promise.resolve();
    }
    async request(message: { kind: string; input?: string }): Promise<unknown> {
      if (message.kind === "compile") {
        return { kind: "compiled", program: new ArrayBuffer(1) };
      }
      if (message.input === HANG) {
        return await new Promise(() => undefined);
      }
      return { kind: "result", status: "ok", stdout: "1", stderr: "", timeMs: 1 };
    }
    dispose(): void {
      this.#closed = true;
    }
  } as never,
}));

beforeEach(() => {
  starts.count = 0;
  vi.stubGlobal("document", { baseURI: "https://example.test/" });
  vi.mocked(loadAssets).mockImplementation(async (_family, { onBytes }) => {
    onBytes?.(10);
    await Promise.resolve();
    return { "engine.js": new ArrayBuffer(1) };
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function job(
  family: LanguageFamily,
  inputs: string[],
  onProgress: (progress: RunProgress) => void,
) {
  return {
    language: {
      id: languageId(family),
      name: family,
      shortName: family,
      toolchain: { family, kind: "unknown" },
    },
    source: "",
    tests: inputs.map((input, index) => ({ id: String(index), input, expected: "1" })),
    limits: { memoryBytes: 64 * 1024 * 1024, timeMs: 5 },
    onProgress,
  };
}

it("keeps Python progress on the tests while each test gets a fresh interpreter", async () => {
  const runner = createRunner({ assetsBaseUrl: "/assets/" });
  const seen: RunProgress[] = [];
  await runner.run(
    job("python", ["a", "b"], (progress) => {
      seen.push(progress);
    }),
  );
  expect(starts.count).toBe(2);
  expect(seen.map((progress) => progress.phase)).toEqual([
    "download",
    "download",
    "start",
    "compile",
    "test",
    "test",
  ]);
  runner.dispose();
});

it("goes on to the next test after a time limit without announcing a restart", async () => {
  const runner = createRunner({ assetsBaseUrl: "/assets/" });
  await runner.preload("cpp");
  const seen: RunProgress[] = [];
  const report = await runner.run(
    job("cpp", [HANG, "a"], (progress) => {
      seen.push(progress);
    }),
  );
  expect(report).toMatchObject({ tests: [{ verdict: "TL" }, { verdict: "OK" }] });
  expect(starts.count).toBe(2);
  expect(seen).toEqual([
    { phase: "compile" },
    { phase: "test", index: 1, total: 2 },
    { phase: "test", index: 2, total: 2 },
  ]);
  runner.dispose();
});

it("does not let a waiting job's progress handler break the job that loads", async () => {
  const runner = createRunner({ assetsBaseUrl: "/assets/" });
  const first = runner.run(job("c", ["a"], () => undefined));
  const second = runner.run(
    job("c", ["a"], (progress) => {
      if (progress.phase !== "test") {
        throw new Error("Host handler failed");
      }
    }),
  );
  await expect(first).resolves.toMatchObject({ tests: [{ verdict: "OK" }] });
  await expect(second).resolves.toMatchObject({ tests: [{ verdict: "OK" }] });
  runner.dispose();
});

it("keeps one subscription per job when two jobs share a handler", async () => {
  const gate = Promise.withResolvers<undefined>();
  vi.mocked(loadAssets).mockImplementation(async (_family, { onBytes }) => {
    onBytes?.(10);
    await gate.promise;
    return { "engine.js": new ArrayBuffer(1) };
  });
  const runner = createRunner({ assetsBaseUrl: "/assets/" });
  const seen: RunProgress[] = [];
  const handler = (progress: RunProgress) => {
    seen.push(progress);
  };
  const preload = runner.preload("c");
  const first = runner.run(job("c", ["a"], handler));
  const second = runner.run(job("c", ["a"], handler));
  await Promise.resolve();
  gate.resolve(undefined);
  await Promise.all([preload, first, second]);
  // Both waiting jobs see the start of the preload, not one of them.
  expect(seen.filter((progress) => progress.phase === "start")).toHaveLength(2);
  runner.dispose();
});
