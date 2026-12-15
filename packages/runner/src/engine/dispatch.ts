import { command, type Command, type Reply } from "../protocol.ts";

export function serve(handle: (message: Command) => Promise<Reply>): void {
  // eslint-disable-next-line sonarjs/post-message -- A dedicated worker receives requests only from its owning sandbox.
  globalThis.addEventListener("message", (event: MessageEvent<unknown>) => {
    const port = event.ports[0];
    if (port !== undefined) {
      void respond(event.data, port, handle);
    }
  });
}
async function respond(
  data: unknown,
  port: MessagePort,
  handle: (message: Command) => Promise<Reply>,
): Promise<void> {
  try {
    port.postMessage(await handle(command.parse(data)));
  } catch (error) {
    port.postMessage({
      kind: "error",
      message: (error instanceof Error ? error.message : "Engine failure").slice(0, 512),
    } satisfies Reply);
  } finally {
    port.close();
  }
}
