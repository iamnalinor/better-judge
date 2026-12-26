// Usage: node run.mjs chromium|firefox <browser binary>. See README.md.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";

const [, , name, binary] = process.argv;
const work = mkdtempSync(path.join(tmpdir(), "bj-spike-"));
const extension = path.join(import.meta.dirname, "extension");
const seen = new Map();
// A TLS socket cannot send RST itself, so keep the TCP socket below it.
const tcpByPort = new Map();
let socketCount = 0;
const report = Promise.withResolvers();

const read = async (request) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
};
const handler = async (request, response) => {
  const url = new URL(request.url, "http://x");
  const id = url.searchParams.get("id");
  const socket = request.socket;
  socket.spikeRequests = (socket.spikeRequests ?? 0) + 1;
  const body = await read(request);
  const json = (value) => {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(value));
  };
  switch (url.pathname) {
    case "/drop": {
      // The request has been processed in full: a replay would be a duplicate submission.
      const list = seen.get(id) ?? [];
      list.push({ socket: socket.spikeId, requestOnSocket: socket.spikeRequests, bytes: body.length });
      seen.set(id, list);
      if (url.searchParams.get("mode") === "rst") tcpByPort.get(socket.remotePort).resetAndDestroy();
      else socket.end();
      return;
    }
    case "/seen-post": {
      seen.set(id, [...(seen.get(id) ?? []), { origin: request.headers.origin }]);
      return json({});
    }
    case "/progress": {
      console.error("progress:", url.searchParams.get("step"));
      return json({});
    }
    case "/seen": return json({ arrivals: seen.get(id) ?? [] });
    case "/set-cookie": {
      response.setHeader("set-cookie", "EJSID=00000000000000aa; Path=/; SameSite=Lax");
      return response.end("cookie set");
    }
    case "/redirect": return response.writeHead(302, { location: "/echo" }).end();
    case "/binary": return response.end(Buffer.from(Array.from({ length: 4096 }, (_, i) => i % 256)));
    case "/report": {
      report.resolve(JSON.parse(body.toString()));
      return json({});
    }
    default: return json({ method: request.method, headers: request.headers, bytes: body.length });
  }
};
const track = (server, event) => server.on(event, (socket) => { socket.spikeId = ++socketCount; socket.on("error", () => {}); });
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", `${work}/key.pem`, "-out", `${work}/cert.pem`], { stdio: "ignore" });
const plain = track(http.createServer({ keepAliveTimeout: 60_000 }, handler), "connection").listen(9101);
const secure = track(https.createServer({ keepAliveTimeout: 60_000, key: readFileSync(`${work}/key.pem`), cert: readFileSync(`${work}/cert.pem`) }, handler), "secureConnection").listen(9102, "127.0.0.1");

const launchFirefox = async () => {
  const child = spawn(binary, ["--headless", "--no-remote", "--profile", work, "--remote-debugging-port", "9222"], { stdio: ["ignore", "ignore", "pipe"] });
  const endpoint = await new Promise((resolve) => {
    let text = "";
    child.stderr.on("data", (data) => {
      text += data;
      const match = /WebDriver BiDi listening on (ws:\S+)/u.exec(text);
      if (match) resolve(match[1]);
    });
  });
  const socket = new WebSocket(`${endpoint}/session`);
  await new Promise((resolve) => socket.addEventListener("open", resolve));
  let next = 0;
  const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    pending.get(message.id)?.(message);
  });
  const call = (method, params) => new Promise((resolve, reject) => {
    const id = ++next;
    pending.set(id, (message) => (message.type === "error" ? reject(new Error(`${method}: ${message.message}`)) : resolve(message.result)));
    socket.send(JSON.stringify({ id, method, params }));
  });
  await call("session.new", { capabilities: { alwaysMatch: { acceptInsecureCerts: true } } });
  await call("webExtension.install", { extensionData: { type: "path", path: extension } });
  return child;
};
const launchChromium = () => spawn(binary, [
  "--headless=new", "--no-first-run", `--user-data-dir=${work}/profile`, "--ignore-certificate-errors",
  `--disable-extensions-except=${extension}`, `--load-extension=${extension}`, "about:blank",
], { stdio: "ignore" });

for (const server of [plain, secure]) server.on("connection", (socket) => tcpByPort.set(socket.remotePort, socket));

const child = name === "firefox" ? await launchFirefox() : launchChromium();
const timer = setTimeout(() => report.reject(new Error("No report from the extension within 50 s")), 50_000);
try {
  const result = await report.promise;
  writeFileSync(path.join(import.meta.dirname, `result-${name}.json`), `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 1));
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  clearTimeout(timer);
  child.kill();
  plain.close(); secure.close(); plain.closeAllConnections(); secure.closeAllConnections();
}
