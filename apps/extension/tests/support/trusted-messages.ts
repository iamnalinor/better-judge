import { vi } from "vitest";

/**
jsdom's dispatchEvent always clears isTrusted. Deliver messages as the browser would, straight to the
listeners that are still registered.
*/
export const captureMessages = () => {
  const added = vi.spyOn(globalThis, "addEventListener");
  return (message: Pick<MessageEvent, "data" | "origin" | "source">): void => {
    const event = { ...message, isTrusted: true } as MessageEvent;
    for (const [type, listener, options] of added.mock.calls) {
      const signal = typeof options === "object" ? options.signal : undefined;
      if (type === "message" && typeof listener === "function" && signal?.aborted !== true) {
        listener(event);
      }
    }
  };
};
