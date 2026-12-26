// Stands in front of the stand: records what the server sees, loses replies, changes pages.
import type { Buffer } from "node:buffer";
import type { AddressInfo } from "node:net";

import { once } from "node:events";
import http, { type IncomingMessage as Request, type ServerResponse as Response } from "node:http";
import { buffer } from "node:stream/consumers";
import { setTimeout as delay } from "node:timers/promises";

import { hostileScript, hostileWorker } from "./hostile-page.ts";

type SocketRecord = { id: number; requests: number };

const SAFE_HEADERS = [
  "host",
  "origin",
  "connection",
  "expect",
  "sec-fetch-site",
  "sec-fetch-mode",
  "sec-fetch-dest",
];

/** The body may hold a password or a session, so only the action leaves this function. */
const readAction: (body: string) => string = (body) =>
  /name="action"\r\n\r\n([\w-]+)/u.exec(body)?.[1] ?? new URLSearchParams(body).get("action") ?? "";

const withoutQuery: (value: string | undefined) => null | string = (value) =>
  (value?.includes("?") === true ? `${value.split("?", 1)[0] ?? ""}?…` : value) ?? null;

const describe: (
  request: Request,
  action: string,
  record: SocketRecord | undefined,
) => SpikeArrival = ({ method = "", url = "/", headers }, action, record) => ({
  method,
  path: withoutQuery(url) ?? "",
  action,
  socket: record?.id ?? 0,
  requestOnSocket: record?.requests ?? 0,
  headers: Object.fromEntries(SAFE_HEADERS.map((name) => [name, headers[name] ?? null])),
  referer: withoutQuery(headers.referer),
  cookies: (headers.cookie ?? "")
    .split(";")
    .map((pair) => pair.split("=", 1)[0]?.trim() ?? "")
    .filter(Boolean),
});

const forward: (judge: string, request: Request, body: Buffer) => Promise<Request> = async (
  judge,
  { method, url = "/", headers },
  body,
) => {
  const { expect: _expect, "accept-encoding": _encoding, ...rest } = headers;
  const upstream = http.request(new URL(url, judge), {
    ...(method !== undefined && { method }),
    headers: { ...rest, connection: "close" },
  });
  upstream.end(body);
  const [reply] = (await once(upstream, "response")) as [Request];
  return reply;
};

const relay: (reply: Request, plan: SpikePlan, response: Response) => Promise<void> = async (
  reply,
  plan,
  response,
) => {
  const body = await buffer(reply);
  const {
    // Node answers for this connection itself: a client that asked to close it must see `close`.
    connection: _connection,
    "content-length": _length,
    "transfer-encoding": _coding,
    ...headers
  } = reply.headers;
  const isPage = headers["content-type"]?.startsWith("text/html") === true;
  if (isPage && plan.csp !== undefined) {
    headers["content-security-policy"] = plan.csp;
  }
  response.writeHead(reply.statusCode ?? 502, headers);
  response.end(
    isPage && plan.isHostile === true
      ? body.toString().replace("<head>", () => `<head><script>${hostileScript}</script>`)
      : body,
  );
};

type Loss = NonNullable<SpikePlan["lose"]>;

const drop: (request: Request, how: Loss["how"]) => void = ({ socket }, how) => {
  if (how === "rst") {
    socket.resetAndDestroy();
  } else {
    socket.destroy();
  }
};

type State = {
  readonly judge: string;
  readonly log: SpikeArrival[];
  readonly sockets: WeakMap<object, SocketRecord>;
  readonly current: { plan: SpikePlan; sockets: number; lost: number };
};

/** Reads the request in full and records it, as a server that has accepted it would. */
const receive: (state: State, request: Request) => Promise<{ body: Buffer; action: string }> =
  async ({ sockets, log }, request) => {
    const record = sockets.get(request.socket);
    if (record !== undefined) {
      record.requests += 1;
    }
    const body = await buffer(request);
    const action = readAction(body.toString("latin1"));
    log.push(describe(request, action, record));
    return { body, action };
  };

const lose: (state: State, request: Request, body: Buffer) => Promise<void> = async (
  state,
  request,
  body,
) => {
  const { judge, current } = state;
  const { plan } = current;
  current.lost += 1;
  if (plan.lose?.isForwarded === true) {
    // The judge answers when it has finished with the submission.
    await buffer(await forward(judge, request, body));
  }
  drop(request, plan.lose?.how ?? "fin");
};

const handle: (state: State, request: Request, response: Response) => Promise<void> = async (
  state,
  request,
  response,
) => {
  const {
    judge,
    current: { plan, lost },
  } = state;
  const { body, action } = await receive(state, request);
  if (request.url === "/spike-worker.js") {
    response.setHeader("content-type", "text/javascript");
    response.end(hostileWorker);
    return;
  }
  if (plan.lose?.action === action && lost < plan.lose.times) {
    await lose(state, request, body);
    return;
  }
  if (plan.delay?.action === action) {
    await delay(plan.delay.ms);
  }
  await relay(await forward(judge, request, body), plan, response);
};

const createServer: (state: State) => http.Server = (state) => {
  const { current } = state;
  const listener: (request: Request, response: Response) => void = (request, response) => {
    const answer = async () => {
      try {
        await handle(state, request, response);
      } catch {
        // The browser gave up on this request, or the plan dropped its connection.
        request.socket.destroy();
      }
    };
    void answer();
  };
  const server = http.createServer({ keepAliveTimeout: 60_000 }, listener);
  server.on("connection", (socket) => {
    current.sockets += 1;
    state.sockets.set(socket, { id: current.sockets, requests: 0 });
  });
  server.on("checkContinue", (request: Request, response: Response) => {
    if (current.plan.hasInterimReply !== false) {
      response.writeContinue();
    }
    listener(request, response);
  });
  return server;
};

export const startFront: (judge: string) => Promise<SpikeFront> = async (judge) => {
  const state: State = {
    judge,
    log: [],
    sockets: new WeakMap(),
    current: { plan: {}, sockets: 0, lost: 0 },
  };
  const server = createServer(state);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return {
    port,
    setPlan: (plan) => {
      state.current.plan = plan;
      state.current.lost = 0;
    },
    take: () => state.log.splice(0),
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
};
