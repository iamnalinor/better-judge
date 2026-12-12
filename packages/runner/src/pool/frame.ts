import { boot, command, type Reply } from "../protocol.ts";

// Only the embedding window can supply the initial port. User code runs one realm further away.
function attach(event: MessageEvent<unknown>): void {
  const port = event.ports[0];
  const decoded = boot.safeParse(event.data);
  if (port === undefined || !decoded.success || event.source !== globalThis.parent) {
    return;
  }
  globalThis.removeEventListener("message", attach);
  const url = URL.createObjectURL(new Blob([decoded.data.script], { type: "text/javascript" }));
  const worker = new Worker(url);
  const stop = () => {
    worker.terminate();
    URL.revokeObjectURL(url);
    port.close();
  };
  globalThis.addEventListener("pagehide", stop, { once: true });
  worker.addEventListener("error", () => {
    port.postMessage({
      kind: "error",
      message: "Engine worker failed to start or crashed",
    } satisfies Reply);
  });
  port.addEventListener("message", (request: MessageEvent<unknown>) => {
    const decoded = command.safeParse(request.data);
    if (!decoded.success) {
      const reply = request.ports[0];
      reply?.postMessage({ kind: "error", message: "Invalid engine request" } satisfies Reply);
      reply?.close();
      return;
    }
    const message = decoded.data;
    const transfers = message.kind === "load" ? Object.values(message.assets) : [];
    worker.postMessage(message, [...request.ports, ...transfers]);
  });
  port.start();
  port.postMessage({ kind: "ready" } satisfies Reply);
}
// eslint-disable-next-line sonarjs/post-message -- attach authenticates the parent window by identity for the opaque-origin handshake.
globalThis.addEventListener("message", attach);
