import { type AddressInfo, connect, createServer, type Socket } from "node:net";

/** Reads one whole HTTP exchange by opening a connection of its own. */
async function exchange(port: number, request: Buffer): Promise<Buffer> {
  const { promise, resolve, reject } = Promise.withResolvers<Buffer>();
  const chunks: Buffer[] = [];
  const upstream = connect(port, "127.0.0.1", () => {
    upstream.write(request);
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
  readonly submissions: string[];
  /** Hands over the fault chosen for the next submission, once. */
  readonly takeFault: () => Fault | undefined;
};

async function relay(socket: Socket, request: Buffer, stand: Stand): Promise<void> {
  let reply = await exchange(stand.port, request);
  if (request.includes("submit-run")) {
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
      reply = await exchange(stand.port, request);
      stand.submissions.push(reply.toString("utf8"));
    }
  }
  socket.end(reply);
}

function serve(socket: Socket, stand: Stand): void {
  let received = Buffer.alloc(0);
  const answer = async (request: Buffer) => {
    try {
      await relay(socket, request, stand);
    } catch {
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
A TCP proxy in front of a loopback stand. After eJudge has answered `submit-run`, a fault withholds the
reply. `drop` cuts the connection. `repeat` sends the same bytes again, as a browser does by itself
after a lost connection, and returns only the second reply.
*/
export async function lostConnectionProxy(standPort: number): Promise<{
  readonly origin: string;
  /** Spoils the next submission only. */
  readonly failNext: (fault: Fault) => void;
  /** Raw replies eJudge gave since `failNext`, including the withheld one. */
  readonly submissions: readonly string[];
  readonly close: () => void;
}> {
  let fault: Fault | undefined;
  const submissions: string[] = [];
  const takeFault = () => {
    const current = fault;
    fault = undefined;
    return current;
  };
  const server = createServer((socket) => {
    serve(socket, { port: standPort, submissions, takeFault });
  });
  const { promise, resolve } = Promise.withResolvers<undefined>();
  server.listen(0, "127.0.0.1", () => {
    resolve(undefined);
  });
  await promise;

  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${String(port)}`,
    failNext: (next) => {
      fault = next;
      submissions.length = 0;
    },
    submissions,
    close: () => {
      server.close();
    },
  };
}
