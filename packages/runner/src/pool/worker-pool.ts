import type { LanguageFamily, RunProgress } from "@better-judge/contract";

import type { Assets } from "../protocol.ts";

import { abortError, withWatchdog } from "../limits/watchdog.ts";
import { guardProgress } from "../progress.ts";
import { loadAssets, loadFrame } from "./assets.ts";
import { Sandbox } from "./sandbox.ts";

/** Download updates come at most once per this many bytes, besides the first and the last. */
const DOWNLOAD_STEP = 256 * 1024;

type LoadProgress = Extract<RunProgress, { phase: "download" | "start" }>;
type Subscription = { readonly notify: (progress: LoadProgress) => void };

export class FamilySlot {
  /** One entry per subscription, so two jobs with the same handler stay subscribed separately. */
  readonly #observers = new Set<Subscription>();
  /** The phase of a load in progress, replayed to jobs that start waiting midway. */
  #loading: LoadProgress | undefined;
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
    this.#loading = progress;
    for (const subscription of this.#observers) {
      subscription.notify(progress);
    }
  }
  async #loadBundle(deadline: AbortSignal) {
    // Each attempt owns both requests, including any chunks queued when its sibling fails.
    const attempt = new AbortController();
    const signal = AbortSignal.any([deadline, attempt.signal]);
    try {
      const [assets, bootstrap] = await Promise.all([
        this.#download(signal),
        loadFrame(this.#base, signal),
      ]);
      signal.throwIfAborted();
      return { assets, bootstrap };
    } finally {
      attempt.abort();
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
        if (signal.aborted || loadedBytes - reported < DOWNLOAD_STEP) {
          return;
        }
        reported = loadedBytes;
        this.#emit({ phase: "download", loadedBytes });
      },
    });
    signal.throwIfAborted();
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
    const subscription = { notify: guardProgress(observer) };
    this.#observers.add(subscription);
    if (this.#loading !== undefined) {
      subscription.notify(this.#loading);
    }
    return () => {
      this.#observers.delete(subscription);
    };
  }
  /** A sandbox replaced between the tests of a running job is part of that test, not a load. */
  async prepare(
    memoryBytes: number,
    signal: AbortSignal,
    { isRestart = false }: { isRestart?: boolean } = {},
  ): Promise<Sandbox> {
    if (
      this.#sandbox !== undefined &&
      !this.#sandbox.isClosed &&
      (this.#family !== "python" || this.#sandbox.memoryBytes === memoryBytes)
    ) {
      return this.#sandbox;
    }
    this.reset();
    try {
      return await withWatchdog({ stage: "load" }, signal, async (deadline) => {
        if (this.#bundle === undefined) {
          this.#bundle = await this.#loadBundle(deadline);
        }
        const { assets, bootstrap } = this.#bundle;
        deadline.throwIfAborted();
        if (!isRestart) {
          this.#emit({ phase: "start" });
        }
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
    } finally {
      this.#loading = undefined;
    }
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
