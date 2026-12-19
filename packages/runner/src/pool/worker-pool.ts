import type { LanguageFamily, RunProgress } from "@better-judge/contract";

import type { Assets } from "../protocol.ts";

import { abortError, withWatchdog } from "../limits/watchdog.ts";
import { loadAssets, loadFrame } from "./assets.ts";
import { Sandbox } from "./sandbox.ts";

/** Download updates come at most once per this many bytes, besides the first and the last. */
const DOWNLOAD_STEP = 256 * 1024;

type LoadProgress = Extract<RunProgress, { phase: "download" | "start" }>;

export class FamilySlot {
  readonly #observers = new Set<(progress: LoadProgress) => void>();
  #sandbox: Sandbox | undefined;
  #bundle: undefined | { assets: Assets; bootstrap: string | URL };
  readonly #base: URL;
  readonly #family: LanguageFamily;
  #tail: Promise<void> = Promise.resolve();
  constructor(base: URL, family: LanguageFamily) {
    this.#base = base;
    this.#family = family;
  }
  #reserve() {
    const turn = Promise.withResolvers<undefined>();
    const previous = this.#tail;
    this.#tail = (async () => {
      await previous;
      await turn.promise;
    })();
    return {
      previous,
      release: () => {
        turn.resolve(undefined);
      },
    };
  }
  #emit(progress: LoadProgress): void {
    for (const observer of this.#observers) {
      observer(progress);
    }
  }
  async #download(signal: AbortSignal): Promise<Assets> {
    let loadedBytes = 0;
    let reported = 0;
    this.#emit({ phase: "download", loadedBytes });
    const assets = await loadAssets(this.#family, {
      base: this.#base,
      signal,
      onBytes: (bytes) => {
        loadedBytes += bytes;
        if (loadedBytes - reported < DOWNLOAD_STEP) {
          return;
        }
        reported = loadedBytes;
        this.#emit({ phase: "download", loadedBytes });
      },
    });
    if (reported !== loadedBytes) {
      this.#emit({ phase: "download", loadedBytes });
    }
    return assets;
  }
  async exclusive<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
    const { previous, release } = this.#reserve();
    const aborted = Promise.withResolvers<never>();
    const cancel = () => {
      aborted.reject(abortError());
    };
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) {
      cancel();
    }
    try {
      await Promise.race([previous, aborted.promise]);
      signal.throwIfAborted();
      try {
        return await work();
      } catch (error) {
        this.reset();
        throw error;
      }
    } finally {
      release();
      signal.removeEventListener("abort", cancel);
    }
  }
  /** Loading serves every queued job, so each one that waits can show how it goes. */
  observe(observer: (progress: LoadProgress) => void): () => void {
    this.#observers.add(observer);
    return () => {
      this.#observers.delete(observer);
    };
  }
  async prepare(memoryBytes: number, signal: AbortSignal): Promise<Sandbox> {
    if (
      this.#sandbox !== undefined &&
      !this.#sandbox.isClosed &&
      (this.#family !== "python" || this.#sandbox.memoryBytes === memoryBytes)
    ) {
      return this.#sandbox;
    }
    this.reset();
    return await withWatchdog({ stage: "load" }, signal, async (deadline) => {
      if (this.#bundle === undefined) {
        const [assets, bootstrap] = await Promise.all([
          this.#download(deadline),
          loadFrame(this.#base, deadline),
        ]);
        this.#bundle = { assets, bootstrap };
      }
      const { assets, bootstrap } = this.#bundle;
      deadline.throwIfAborted();
      this.#emit({ phase: "start" });
      const worker = new Sandbox();
      this.#sandbox = worker;
      const script = assets["engine.js"];
      if (script === undefined) {
        throw new Error("No engine in asset manifest");
      }
      await worker.start(bootstrap, new Uint8Array(script).slice().buffer, deadline);
      await worker.load(assets, memoryBytes, deadline);
      return worker;
    });
  }
  reset(): void {
    this.#sandbox?.dispose();
    this.#sandbox = undefined;
  }
  dispose(): void {
    this.reset();
    this.#bundle = undefined;
  }
}
