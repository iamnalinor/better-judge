import { afterEach, expect, it, vi } from "vitest";

import type { RunProgress } from "@better-judge/contract";

import { loadAssets } from "../src/pool/assets.ts";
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

it("tells every observer how much of the toolchain has arrived, then that it starts", async () => {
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
