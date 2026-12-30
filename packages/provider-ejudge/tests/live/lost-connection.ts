import { type AddressInfo, connect, createServer, type Socket } from "node:net";

const DEFAULT_EXCHANGE_TIMEOUT_MS = 15_000;

function trackSocket(sockets: Set<Socket>, socket: Socket): void {
  sockets.add(socket);
  socket.once("close", () => {
    sockets.delete(socket);
  });
}

function safeProxyError(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : "Proxy exchange failed";
}

/** Reads one whole HTTP exchange by opening a connection of its own. */
async function exchange(
  {
    port,
    sockets,
    timeoutMs,
  }: { readonly port: number; readonly sockets: Set<Socket>; readonly timeoutMs: number },
  request: Buffer,
): Promise<Buffer> {
  const { promise, resolve, reject } = Promise.withResolvers<Buffer>();
  const chunks: Buffer[] = [];
  const upstream = connect(port, "127.0.0.1", () => {
    upstream.write(request);
  });
  trackSocket(sockets, upstream);
  upstream.setTimeout(timeoutMs, () => {
    upstream.destroy(new Error(`Upstream exchange timed out after ${timeoutMs} ms`));
  });
  upstream.on("data", (chunk) => {
    chunks.push(Buffer.from(chunk));
  });
  upstream.on("end", () => {
    resolve(Buffer.concat(chunks));
  });
  upstream.on("error", reject);
  return await promise;
}

/** The request once its body is complete, asking the server to close the connection after the reply. */
function completeRequest(data: Buffer): Buffer | undefined {
  const boundary = data.indexOf("\r\n\r\n");
  if (boundary === -1) {
    return undefined;
  }
  const head = data.subarray(0, boundary).toString("latin1");
  const length = Number(/^content-length: *(\d+)$/imu.exec(head)?.[1] ?? 0);
  const body = data.subarray(boundary + 4);
  if (body.length < length) {
    return undefined;
  }
  const headers = head
    .split("\r\n")
    .filter((line) => !/^connection:/iu.test(line))
    .join("\r\n");
  return Buffer.concat([Buffer.from(`${headers}\r\nConnection: close\r\n\r\n`, "latin1"), body]);
}

/** `drop` loses the reply. A function also repeats the request once it settles. */
type Fault = "drop" | "repeat" | (() => Promise<void>);

type Stand = {
  readonly port: number;
  readonly timeoutMs: number;
  readonly sockets: Set<Socket>;
  readonly submissions: string[];
  readonly errors: string[];
  /** Hands over the fault chosen for the next submission, once. */
  readonly takeFault: () => Fault | undefined;
};

async function relay(socket: Socket, request: Buffer, stand: Stand): Promise<void> {
  const target = { port: stand.port, sockets: stand.sockets, timeoutMs: stand.timeoutMs };
  let reply = await exchange(target, request);
  if (request.includes("submit-run") || request.includes("submit-clar")) {
    stand.submissions.push(reply.toString("utf8"));
    const fault = stand.takeFault();
    if (fault === "drop") {
      socket.resetAndDestroy();
      return;
    }
    if (fault !== undefined) {
      if (fault !== "repeat") {
        await fault();
      }
      reply = await exchange(target, request);
      stand.submissions.push(reply.toString("utf8"));
    }
  }
  socket.end(reply);
}

function serve(socket: Socket, stand: Stand): void {
  trackSocket(stand.sockets, socket);
  let received = Buffer.alloc(0);
  const answer = async (request: Buffer) => {
    try {
      await relay(socket, request, stand);
    } catch (error) {
      stand.errors.push(safeProxyError(error));
      socket.destroy();
    }
  };
  socket.on("error", () => {
    socket.destroy();
  });
  socket.on("data", (chunk) => {
    received = Buffer.concat([received, Buffer.from(chunk)]);
    const request = completeRequest(received);
    if (request === undefined) {
      return;
    }
    received = Buffer.alloc(0);
    void answer(request);
  });
}

/**
A TCP proxy in front of a loopback stand. After eJudge has answered `submit-run` or
`submit-clar`, a fault withholds the
reply. `drop` cuts the connection. `repeat` sends the same bytes again, as a browser does by itself
after a lost connection, and returns only the second reply.
*/
export async function lostConnectionProxy(
  standPort: number,
  options: { readonly exchangeTimeoutMs?: number } = {},
): Promise<{
  readonly origin: string;
  /** Spoils the next submission only. */
  readonly failNext: (fault: Fault) => void;
  /** Raw replies eJudge gave since `failNext`, including the withheld one. */
  readonly submissions: readonly string[];
  /** Sanitized upstream proxy errors observed since `failNext`, without raw traffic. */
  readonly errors: readonly string[];
  readonly close: () => void;
}> {
  let fault: Fault | undefined;
  const submissions: string[] = [];
  const errors: string[] = [];
  const sockets = new Set<Socket>();
  const timeoutMs = options.exchangeTimeoutMs ?? DEFAULT_EXCHANGE_TIMEOUT_MS;
  const takeFault = () => {
    const current = fault;
    fault = undefined;
    return current;
  };
  const server = createServer((socket) => {
    serve(socket, { port: standPort, timeoutMs, sockets, submissions, errors, takeFault });
  });
  const { promise, resolve, reject } = Promise.withResolvers<undefined>();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    server.off("error", reject);
    resolve(undefined);
  });
  await promise;

  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${String(port)}`,
    failNext: (next) => {
      fault = next;
      submissions.length = 0;
      errors.length = 0;
    },
    submissions,
    errors,
    close: () => {
      for (const socket of sockets) {
        socket.destroy();
      }
      sockets.clear();
      server.close();
    },
  };
}
