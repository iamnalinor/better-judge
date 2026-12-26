// Usage: node run.mjs chromium|firefox <browser binary>. See README.md.
import { Buffer } from "node:buffer";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { clearTimeout, setTimeout } from "node:timers";

/** @typedef {import("node:http").IncomingMessage} Request */
/** @typedef {import("node:http").ServerResponse} Response */
/** @typedef {{ url: URL, id: string, body: Buffer, request: Request, response: Response }} Context */
/** @typedef {{ id: number, requests: number }} SocketRecord */
/** @typedef {{ id?: number, type?: string, message?: string }} BidiMessage */

const [name, binary] = process.argv.slice(2);
if (binary === undefined || (name !== "chromium" && name !== "firefox")) {
  throw new Error("Usage: node run.mjs chromium|firefox <browser binary>");
}
const work = mkdtempSync(path.join(tmpdir(), "bj-spike-"));
const extension = path.join(import.meta.dirname, "extension");
/** @type {Map<string, unknown[]>} */
const seen = new Map();
/** @type {WeakMap<import("node:net").Socket, SocketRecord>} */
const sockets = new WeakMap();
// A TLS socket cannot send RST itself, so keep the TCP socket below it.
/** @type {Map<number | undefined, import("node:net").Socket>} */
const tcpByPort = new Map();
const counters = { sockets: 0 };
/** @type {PromiseWithResolvers<unknown>} */
const report = Promise.withResolvers();

/** @type {(response: Response, value: unknown) => void} */
const json = (response, value) => {
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify(value));
};

/** @type {(id: string, arrival: unknown) => void} */
const remember = (id, arrival) => {
  seen.set(id, [...(seen.get(id) ?? []), arrival]);
};

/** @type {Map<string, (context: Context) => void>} */
const routes = new Map([
  [
    "/drop",
    ({ url, id, body, request: { socket } }) => {
      // The request has been processed in full: a replay would be a duplicate submission.
      const record = sockets.get(socket);
      remember(id, {
        socket: record?.id,
        requestOnSocket: record?.requests,
        bytes: body.length,
      });
      if (url.searchParams.get("mode") === "rst") {
        tcpByPort.get(socket.remotePort)?.resetAndDestroy();
      } else {
        socket.end();
      }
    },
  ],
  [
    "/seen-post",
    ({ id, request, response }) => {
      remember(id, { origin: request.headers.origin });
      json(response, {});
    },
  ],
  [
    "/progress",
    ({ url, response }) => {
      process.stderr.write(`progress: ${url.searchParams.get("step") ?? ""}\n`);
      json(response, {});
    },
  ],
  [
    "/seen",
    ({ id, response }) => {
      json(response, { arrivals: seen.get(id) ?? [] });
    },
  ],
  [
    "/set-cookie",
    ({ response }) => {
      response.setHeader("set-cookie", "EJSID=00000000000000aa; Path=/; SameSite=Lax");
      response.end("cookie set");
    },
  ],
  [
    "/redirect",
    ({ response }) => {
      response.writeHead(302, { location: "/echo" }).end();
    },
  ],
  [
    "/binary",
    ({ response }) => {
      response.end(Buffer.from(Array.from({ length: 4096 }, (_, index) => index % 256)));
    },
  ],
  [
    "/report",
    ({ body, response }) => {
      report.resolve(JSON.parse(body.toString()));
      json(response, {});
    },
  ],
]);

/** @type {(request: Request, response: Response) => Promise<void>} */
const handle = async (request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const record = sockets.get(request.socket);
  if (record !== undefined) {
    record.requests += 1;
  }
  /** @type {Buffer[]} */
  const chunks = await Array.fromAsync(request);
  const body = Buffer.concat(chunks);
  const route = routes.get(url.pathname);
  if (route === undefined) {
    json(response, { method: request.method, headers: request.headers, bytes: body.length });
    return;
  }
  route({ url, id: url.searchParams.get("id") ?? "", body, request, response });
};

/** @type {(request: Request, response: Response) => void} */
const listener = (request, response) => {
  void handle(request, response);
};

/** @type {(socket: import("node:net").Socket) => void} */
const track = (socket) => {
  counters.sockets += 1;
  sockets.set(socket, { id: counters.sockets, requests: 0 });
  // Dropped connections report errors that the arrivals already describe.
  socket.on("error", () => undefined);
};

// One PEM bundle with a throwaway key and a certificate for 127.0.0.1.
const pem = execFileSync(
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- The developer's toolchain supplies openssl.
  "openssl",
  [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "2",
    "-subj",
    "/CN=127.0.0.1",
    "-addext",
    "subjectAltName=IP:127.0.0.1",
    "-keyout",
    "-",
    "-out",
    "-",
  ],
  { stdio: ["ignore", "pipe", "ignore"] },
);
const plain = http.createServer({ keepAliveTimeout: 60_000 }, listener);
const secure = https.createServer({ keepAliveTimeout: 60_000, key: pem, cert: pem }, listener);
plain.on("connection", track);
secure.on("secureConnection", track);
for (const server of [plain, secure]) {
  server.on("connection", (socket) => {
    tcpByPort.set(socket.remotePort, socket);
  });
}
plain.listen(9101);
secure.listen(9102, "127.0.0.1");

/** @type {(endpoint: string) => Promise<(method: string, params: unknown) => Promise<void>>} */
const connectBidi = async (endpoint) => {
  const socket = new WebSocket(`${endpoint}/session`);
  await new Promise((resolve) => {
    socket.addEventListener("open", resolve);
  });
  /** @type {Map<number | undefined, PromiseWithResolvers<BidiMessage>>} */
  const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    /** @type {unknown} */
    const value = JSON.parse(String(data));
    const message = /** @type {BidiMessage} */ (value);
    pending.get(message.id)?.resolve(message);
  });
  return async (method, params) => {
    const id = pending.size + 1;
    /** @type {PromiseWithResolvers<BidiMessage>} */
    const reply = Promise.withResolvers();
    pending.set(id, reply);
    socket.send(JSON.stringify({ id, method, params }));
    const { type, message = "unknown error" } = await reply.promise;
    if (type === "error") {
      throw new Error(`${method}: ${message}`);
    }
  };
};

const launchFirefox = async () => {
  const child = spawn(
    binary,
    ["--headless", "--no-remote", "--profile", work, "--remote-debugging-port", "9222"],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  /** @type {PromiseWithResolvers<string>} */
  const endpoint = Promise.withResolvers();
  let text = "";
  child.stderr.on("data", (data) => {
    text += String(data);
    const match = /WebDriver BiDi listening on (ws:\S+)/u.exec(text);
    if (match?.[1] !== undefined) {
      endpoint.resolve(match[1]);
    }
  });
  const call = await connectBidi(await endpoint.promise);
  await call("session.new", { capabilities: { alwaysMatch: { acceptInsecureCerts: true } } });
  await call("webExtension.install", { extensionData: { type: "path", path: extension } });
  return child;
};

const launchChromium = () =>
  spawn(
    binary,
    [
      "--headless=new",
      "--no-first-run",
      `--user-data-dir=${work}/profile`,
      "--ignore-certificate-errors",
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );

const child = name === "firefox" ? await launchFirefox() : launchChromium();
const timer = setTimeout(() => {
  report.reject(new Error("No report from the extension within 50 s"));
}, 50_000);
try {
  const result = await report.promise;
  const text = JSON.stringify(result, null, 2);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- The name is one of two checked literals.
  writeFileSync(path.join(import.meta.dirname, `result-${name}.json`), `${text}\n`);
  process.stdout.write(`${text}\n`);
} catch (error) {
  process.stderr.write(`${String(error)}\n`);
  process.exitCode = 1;
} finally {
  clearTimeout(timer);
  child.kill();
  for (const server of [plain, secure]) {
    server.close();
    server.closeAllConnections();
  }
}
