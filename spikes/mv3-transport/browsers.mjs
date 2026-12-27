// Starts a browser with the unpacked extension. Failures and cleanups go to the caller.
import { spawn } from "node:child_process";

/** @typedef {{ id?: number, type?: string, message?: string }} BidiMessage */
/** @typedef {{ binary: string, extension: string, fail: (reason: unknown) => void, onCleanup: (cleanup: () => void) => void, work: string }} Launch */

/** @type {(child: import("node:child_process").ChildProcess, launch: Launch) => void} */
const watch = (child, { fail, onCleanup }) => {
  child.once("error", fail);
  child.once("exit", (code) => {
    fail(new Error(`The browser exited with code ${String(code)} before the report`));
  });
  onCleanup(() => {
    child.kill();
  });
};

/** @type {(endpoint: string, launch: Launch) => Promise<(method: string, params: unknown) => Promise<void>>} */
const connectBidi = async (endpoint, { fail, onCleanup }) => {
  const socket = new WebSocket(`${endpoint}/session`);
  onCleanup(() => {
    socket.close();
  });
  socket.addEventListener("close", () => {
    fail(new Error("Firefox closed the WebDriver BiDi connection"));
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

/** @type {(launch: Launch) => Promise<void>} */
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- The type is in the JSDoc above.
export const launchFirefox = async (launch) => {
  const { binary, extension, work } = launch;
  const child = spawn(
    binary,
    ["--headless", "--no-remote", "--profile", work, "--remote-debugging-port", "9222"],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  watch(child, launch);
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
  const call = await connectBidi(await endpoint.promise, launch);
  await call("session.new", { capabilities: { alwaysMatch: { acceptInsecureCerts: true } } });
  await call("webExtension.install", { extensionData: { type: "path", path: extension } });
};

/** @type {(launch: Launch) => void} */
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- The type is in the JSDoc above.
export const launchChromium = (launch) => {
  const { binary, extension, work } = launch;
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
  watch(child, launch);
};
