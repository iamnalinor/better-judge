// Usage: node run.mjs chromium|firefox <browser binary>. See README.md.
import { Buffer } from "node:buffer";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
const MAX_BODY_BYTES = 1_000_000;
/** The extension reads it from the server, so another process cannot finish the run by accident. */
const runToken = randomUUID();
/** @type {PromiseWithResolvers<Record<string, unknown>>} */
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
    ({ response, url }) => {
      const value = url.searchParams.get("value") ?? "";
      response.setHeader("set-cookie", `EJSID=${encodeURIComponent(value)}; Path=/; SameSite=Lax`);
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
    "/token",
    ({ response }) => {
      response.end(runToken);
    },
  ],
  [
    "/report",
    ({ body, request, response, url }) => {
      if (request.method !== "POST" || url.searchParams.get("token") !== runToken) {
        response.writeHead(403).end();
        return;
      }
      /** @type {unknown} */
      const value = JSON.parse(body.toString());
      if (typeof value !== "object" || value === null || !("userAgent" in value)) {
        response.writeHead(400).end();
        return;
      }
      report.resolve({ ...value });
      json(response, {});
    },
  ],
]);

// Gives `null` when the body is larger than any request of the experiment.
/** @type {(request: Request) => Promise<Buffer | null>} */
const readBody = async (request) => {
  /** @type {Buffer[]} */
  const chunks = [];
  let size = 0;
  /** @type {AsyncIterable<Buffer>} */
  const parts = request;
  for await (const part of parts) {
    size += part.length;
    if (size > MAX_BODY_BYTES) {
      return null;
    }
    chunks.push(part);
  }
  return Buffer.concat(chunks);
};

/** @type {(request: Request, response: Response) => Promise<void>} */
const handle = async (request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const record = sockets.get(request.socket);
  if (record !== undefined) {
    record.requests += 1;
  }
  const body = await readBody(request);
  if (body === null) {
    response.writeHead(413, { connection: "close" }).end();
    return;
  }
  const route = routes.get(url.pathname);
  if (route === undefined) {
    json(response, { method: request.method, headers: request.headers, bytes: body.length });
    return;
  }
  route({ url, id: url.searchParams.get("id") ?? "", body, request, response });
};

/** @type {(request: Request, response: Response) => Promise<void>} */
const answer = async (request, response) => {
  try {
    await handle(request, response);
  } catch (error) {
    process.stderr.write(`${String(error)}\n`);
    if (response.headersSent) {
      response.destroy();
    } else {
      response.writeHead(400).end();
    }
  }
};

/** @type {(request: Request, response: Response) => void} */
const listener = (request, response) => {
  void answer(request, response);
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
// The extension also asks for `localhost`, which it has no permission for. Browsers fall back to IPv4.
plain.listen(9101, "127.0.0.1");
secure.listen(9102, "127.0.0.1");

/** @type {(() => void)[]} */
const cleanups = [];
/** @type {(child: import("node:child_process").ChildProcess) => void} */
const watch = (child) => {
  child.once("error", report.reject);
  child.once("exit", (code) => {
    report.reject(new Error(`The browser exited with code ${String(code)} before the report`));
  });
  cleanups.push(() => {
    child.kill();
  });
};

/** @type {(endpoint: string) => Promise<(method: string, params: unknown) => Promise<void>>} */
const connectBidi = async (endpoint) => {
  const socket = new WebSocket(`${endpoint}/session`);
  cleanups.push(() => {
    socket.close();
  });
  socket.addEventListener("close", () => {
    report.reject(new Error("Firefox closed the WebDriver BiDi connection"));
  });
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
  watch(child);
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
};

const launchChromium = () => {
  const child = spawn(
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
  watch(child);
};

const launch = async () => {
  if (name === "firefox") {
    await launchFirefox();
  } else {
    launchChromium();
  }
  return await report.promise;
};

const timer = setTimeout(() => {
  report.reject(new Error("No report from the extension within 50 s"));
}, 50_000);
try {
  // The report is rejected on a timeout, an exit or a lost connection, also while the browser starts.
  const result = await Promise.race([report.promise, launch()]);
  const text = JSON.stringify(result, null, 2);
  process.stdout.write(`${text}\n`);
  if ("failure" in result) {
    // An incomplete run must not replace the committed measurements.
    process.exitCode = 1;
  } else {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The name is one of two checked literals.
    writeFileSync(path.join(import.meta.dirname, `result-${name}.json`), `${text}\n`);
  }
} catch (error) {
  process.stderr.write(`${String(error)}\n`);
  process.exitCode = 1;
} finally {
  clearTimeout(timer);
  for (const cleanup of cleanups.toReversed()) {
    cleanup();
  }
  for (const server of [plain, secure]) {
    server.close();
    server.closeAllConnections();
  }
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
