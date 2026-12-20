import { afterEach, expect, it, vi } from "vitest";

import type { RunProgress } from "@better-judge/contract";

import { loadAssets, loadFrame } from "../src/pool/assets.ts";
import { FamilySlot } from "../src/pool/worker-pool.ts";

vi.mock(import("../src/pool/assets.ts"), () => ({
  loadFrame: vi.fn().mockResolvedValue("<html></html>"),
  loadAssets: vi.fn(),
}));

vi.mock(import("../src/pool/sandbox.ts"), () => ({
  Sandbox: class {
    readonly isClosed = false;
    memoryBytes = 0;
    async start(): Promise<void> {
      await Promise.resolve();
    }
    async load(): Promise<void> {
      await Promise.resolve();
    }
    dispose(): void {
      this.memoryBytes = 0;
    }
  } as never,
}));

const MIB = 1024 * 1024;

afterEach(() => {
  vi.clearAllMocks();
});

it("tells an observer how much of the toolchain has arrived, then that it starts", async () => {
  vi.mocked(loadAssets).mockImplementation(async (_family, { onBytes }) => {
    for (let part = 0; part < 12; part += 1) {
      onBytes?.(MIB / 8);
    }
    onBytes?.(MIB / 2);
    await Promise.resolve();
    return { "engine.js": new ArrayBuffer(1) };
  });
  const slot = new FamilySlot(new URL("https://assets.example/"), "cpp");
  const seen: RunProgress[] = [];
  const stop = slot.observe((progress) => {
    seen.push(progress);
  });
  await slot.prepare(64 * MIB, new AbortController().signal);
  stop();
  const downloads = seen.filter((progress) => progress.phase === "download");
  expect(downloads[0]).toEqual({ phase: "download", loadedBytes: 0 });
  // Updates come in steps rather than for every network chunk, and the last one is exact.
  expect(downloads.length).toBeLessThan(14);
  expect(downloads.at(-1)).toEqual({ phase: "download", loadedBytes: 2 * MIB });
  expect(seen.at(-1)).toEqual({ phase: "start" });

  const later: RunProgress[] = [];
  slot.observe((progress) => {
    later.push(progress);
  });
  await slot.prepare(64 * MIB, new AbortController().signal);
  expect(later).toEqual([]);
});

it("brings an observer that subscribes midway up to the current phase", async () => {
  const slot = new FamilySlot(new URL("https://assets.example/"), "cpp");
  const early: RunProgress[] = [];
  const late: RunProgress[] = [];
  slot.observe((progress) => {
    early.push(progress);
  });
  vi.mocked(loadAssets).mockImplementation(async (_family, { onBytes }) => {
    onBytes?.(MIB);
    slot.observe((progress) => {
      late.push(progress);
    });
    await Promise.resolve();
    return { "engine.js": new ArrayBuffer(1) };
  });
  await slot.prepare(64 * MIB, new AbortController().signal);
  expect(early).toEqual([
    { phase: "download", loadedBytes: 0 },
    { phase: "download", loadedBytes: MIB },
    { phase: "start" },
  ]);
  expect(late).toEqual([{ phase: "download", loadedBytes: MIB }, { phase: "start" }]);
});

it("keeps loading when one observer throws and leaves the others subscribed", async () => {
  vi.mocked(loadAssets).mockResolvedValue({ "engine.js": new ArrayBuffer(1) });
  const slot = new FamilySlot(new URL("https://assets.example/"), "cpp");
  const seen: RunProgress[] = [];
  const handler = (progress: RunProgress) => {
    seen.push(progress);
  };
  slot.observe(() => {
    throw new Error("Host handler failed");
  });
  const stopFirst = slot.observe(handler);
  slot.observe(handler);
  stopFirst();
  await slot.prepare(64 * MIB, new AbortController().signal);
  expect(seen).toEqual([{ phase: "download", loadedBytes: 0 }, { phase: "start" }]);
});

it("does not report a sandbox restart between tests as loading", async () => {
  vi.mocked(loadAssets).mockResolvedValue({ "engine.js": new ArrayBuffer(1) });
  const slot = new FamilySlot(new URL("https://assets.example/"), "python");
  await slot.prepare(64 * MIB, new AbortController().signal);
  const seen: RunProgress[] = [];
  slot.observe((progress) => {
    seen.push(progress);
  });
  slot.reset();
  await slot.prepare(64 * MIB, new AbortController().signal, { isRestart: true });
  expect(seen).toEqual([]);
});

it("ignores late Clang bytes after a failed frame while the next manifest is pending", async () => {
  const slot = new FamilySlot(new URL("https://assets.example/"), "cpp");
  const clang = Promise.withResolvers<undefined>();
  const manifest = Promise.withResolvers<undefined>();
  const assets = { "engine.js": new ArrayBuffer(1) };
  vi.mocked(loadAssets)
    .mockImplementationOnce(async (_family, { onBytes }) => {
      // Simulate a stream that still delivers a queued chunk after cancellation.
      await clang.promise;
      onBytes?.(MIB);
      onBytes?.(1);
      return assets;
    })
    .mockImplementationOnce(async (_family, { onBytes }) => {
      await manifest.promise;
      onBytes?.(42);
      return assets;
    });
  vi.mocked(loadFrame).mockRejectedValueOnce(new Error("sandbox.html HTTP 404"));
  const signal = new AbortController().signal;
  await expect(slot.prepare(64 * MIB, signal)).rejects.toThrow("sandbox.html HTTP 404");

  const seen: RunProgress[] = [];
  slot.observe((progress) => {
    seen.push(progress);
  });
  const retry = slot.prepare(64 * MIB, signal);
  clang.resolve(undefined);
  await vi.mocked(loadAssets).mock.results[0]?.value;
  expect(seen).toEqual([{ phase: "download", loadedBytes: 0 }]);
  expect(vi.mocked(loadAssets).mock.calls[0]?.[1].signal.aborted).toBe(true);
  manifest.resolve(undefined);
  await retry;
  expect(seen).toEqual([
    { phase: "download", loadedBytes: 0 },
    { phase: "download", loadedBytes: 42 },
    { phase: "start" },
  ]);
});
