import { providerError } from "@better-judge/contract";

import { abortError } from "../limits/watchdog.ts";
import { type Assets, type Command, reply, type Reply } from "../protocol.ts";

async function response(port: MessagePort, signal: AbortSignal): Promise<Reply> {
  const pending = Promise.withResolvers<Reply>();
  const cancel = () => {
    pending.reject(abortError());
  };
  port.addEventListener(
    "message",
    (event: MessageEvent<unknown>) => {
      const decoded = reply.safeParse(event.data);
      if (!decoded.success || decoded.data.kind === "error") {
        pending.reject(
          providerError({ kind: "protocol", retryable: true }, decoded.error ?? event.data, {
            reason: "engine-response",
          }),
        );
      } else {
        pending.resolve(decoded.data);
      }
    },
    { once: true },
  );
  port.start();
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) {
    cancel();
  }
  try {
    return await pending.promise;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

export class Sandbox {
  readonly #frame = document.createElement("iframe");
  readonly #channel = new MessageChannel();
  readonly #closed = new AbortController();
  memoryBytes = 0;
  get isClosed(): boolean {
    return this.#closed.signal.aborted;
  }
  async start(bootstrap: string | URL, script: ArrayBuffer, signal: AbortSignal): Promise<void> {
    const frame = this.#frame;
    frame.hidden = true;
    frame.sandbox.add("allow-scripts");
    frame.referrerPolicy = "no-referrer";
    if (bootstrap instanceof URL) {
      frame.src = bootstrap.href;
    } else {
      // A second navigation could redirect after a successful fetch.
      frame.srcdoc = bootstrap;
    }
    frame.addEventListener(
      "load",
      () => {
        // eslint-disable-next-line sonarjs/post-message -- An opaque origin requires wildcard delivery to this specific iframe.
        frame.contentWindow?.postMessage({ script }, "*", [this.#channel.port2, script]);
      },
      { once: true },
    );
    document.body.append(frame);
    await response(this.#channel.port1, signal);
    this.#channel.port1.addEventListener("message", () => {
      this.#closed.abort();
    });
  }
  async request(message: Command, signal: AbortSignal): Promise<Reply> {
    const channel = new MessageChannel();
    const active = AbortSignal.any([signal, this.#closed.signal]);
    const transfers = message.kind === "load" ? Object.values(message.assets) : [];
    try {
      this.#channel.port1.postMessage(message, [channel.port2, ...transfers]);
      return await response(channel.port1, active);
    } finally {
      channel.port1.close();
    }
  }
  async load(assets: Assets, memoryBytes: number, signal: AbortSignal): Promise<void> {
    const copy: Assets = {};
    for (const [name, buffer] of Object.entries(assets)) {
      if (name !== "engine.js") {
        copy[name] = buffer.slice(0);
      }
    }
    const result = await this.request({ kind: "load", assets: copy, memoryBytes }, signal);
    if (result.kind !== "ready") {
      throw new Error("Engine initialization failed");
    }
    this.memoryBytes = memoryBytes;
  }
  dispose(): void {
    this.#closed.abort();
    this.#channel.port1.close();
    this.#frame.remove();
  }
}
