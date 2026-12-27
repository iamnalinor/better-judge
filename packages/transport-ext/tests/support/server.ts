import { once } from "node:events";
import { createServer, type Server, type Socket } from "node:net";
import { TLSSocket } from "node:tls";

export type ReceivedRequest = {
  readonly connection: number;
  readonly method: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
};

export type Tls = { readonly key: Buffer; readonly cert: Buffer };

/** What happens to the connection once a `/drop` request has been read completely. */
export type Drop = "cut" | "fin" | "rst";

export type JudgeServer = {
  readonly origin: string;
  readonly requests: readonly ReceivedRequest[];
  readonly close: () => void;
};

/** An immediate reset can overtake the interim reply, so it waits as a real server would. */
const RESET_DELAY_MS = 50;

type Peer = { readonly raw: Socket; readonly socket: Socket; readonly drop: Drop };

type Head = {
  readonly method: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly bodyStart: number;
};

const parseHead = (buffer: Buffer): Head | undefined => {
  const end = buffer.indexOf("\r\n\r\n");
  if (end === -1) {
    return undefined;
  }
  const [start = "", ...lines] = buffer.subarray(0, end).toString("latin1").split("\r\n");
  const headers = Object.fromEntries(
    lines.map((line) => {
      const colon = line.indexOf(":");
      return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()];
    }),
  );
  const [method = "", path = ""] = start.split(" ", 2);
  return { method, path, headers, bodyStart: end + 4 };
};

const reply = (
  { socket }: Peer,
  { headers }: ReceivedRequest,
  { status = "200 OK", type = "text/plain", body = Buffer.from("ok"), extra = "" } = {},
): void => {
  const shouldClose = headers["connection"]?.toLowerCase() === "close";
  socket.write(
    `HTTP/1.1 ${status}\r\nContent-Type: ${type}\r\nContent-Length: ${body.length}\r\n` +
      `Set-Cookie: EJSID=from-server; Path=/\r\nConnection: ${shouldClose ? "close" : "keep-alive"}\r\n${extra}\r\n`,
  );
  socket.write(body);
  if (shouldClose) {
    socket.end();
  }
};

const answer = (peer: Peer, request: ReceivedRequest): void => {
  switch (request.path.replace(/\?.*/u, "")) {
    case "/drop": {
      // `fin` closes TLS properly first, `cut` is a bare TCP FIN. They are the same over http.
      if (peer.drop === "rst") {
        setTimeout(() => peer.raw.resetAndDestroy(), RESET_DELAY_MS);
      } else if (peer.drop === "cut") {
        peer.raw.end();
      } else {
        peer.socket.end();
      }
      break;
    }
    case "/binary": {
      reply(peer, request, { body: Buffer.from([0, 255, 13, 10, 208]) });
      break;
    }
    case "/redirect": {
      reply(peer, request, { status: "302 Found", extra: "Location: /read?redirected\r\n" });
      break;
    }
    case "/partial": {
      peer.socket.write("HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\npartial");
      break;
    }
    case "/page": {
      const body = Buffer.from("<script>fetch('/from-page')</script>");
      reply(peer, request, { type: "text/html", body });
      break;
    }
    default: {
      reply(peer, request);
    }
  }
};

const listen = async (server: Server, host: string): Promise<number> => {
  server.listen(0, host);
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Missing HTTP test port");
  }
  return address.port;
};

/** A keep-alive HTTP/1.1 server on a raw socket: it records what arrives, not what was intended. */
export const startJudge = async (
  drop: Drop,
  { tls, host = "127.0.0.1" }: { readonly tls?: Tls; readonly host?: string } = {},
): Promise<JudgeServer> => {
  const requests: ReceivedRequest[] = [];
  const sockets = new Set<Socket>();
  let connections = 0;
  const server = createServer((raw) => {
    const connection = ++connections;
    const socket = tls === undefined ? raw : new TLSSocket(raw, { isServer: true, ...tls });
    const peer = { raw, socket, drop };
    let buffer: Buffer = Buffer.alloc(0);
    let hasContinued = false;
    sockets.add(raw);
    // Browsers drop connections on their own; the recorded requests are what matters.
    raw.on("error", () => undefined);
    socket.on("error", () => undefined);
    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      const head = parseHead(buffer);
      if (head === undefined) {
        return;
      }
      const { bodyStart, ...fields } = head;
      if (!hasContinued && fields.headers["expect"] === "100-continue") {
        hasContinued = true;
        socket.write("HTTP/1.1 100 Continue\r\n\r\n");
      }
      const bodyEnd = bodyStart + Number(fields.headers["content-length"] ?? 0);
      if (buffer.length < bodyEnd) {
        return;
      }
      const request = {
        ...fields,
        connection,
        body: buffer.subarray(bodyStart, bodyEnd).toString(),
      };
      buffer = buffer.subarray(bodyEnd);
      hasContinued = false;
      requests.push(request);
      answer(peer, request);
    });
  });
  const port = await listen(server, host);
  return {
    origin: `${tls === undefined ? "http" : "https"}://${host}:${port}`,
    requests,
    close: () => {
      for (const socket of sockets) {
        socket.destroy();
      }
      server.close();
    },
  };
};
