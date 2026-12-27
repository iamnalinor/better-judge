import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { connect, type Socket } from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

export type RunningBrowser = { readonly version: string; readonly close: () => Promise<void> };

export type MarionetteClient = {
  readonly command: (name: string, parameters: object) => Promise<unknown>;
  readonly close: () => void;
};

const MARIONETTE_TIMEOUT_MS = 30_000;

/** Starts the full Chromium: Playwright's headless shell has no extensions. */
export const launchChromium = async (
  binary: string | undefined,
  { extension, profile }: { extension: string; profile: string },
): Promise<RunningBrowser> => {
  const context = await chromium.launchPersistentContext(profile, {
    ...(binary === undefined ? { channel: "chromium" } : { executablePath: binary }),
    ignoreHTTPSErrors: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  return {
    version: `Chromium ${context.browser()?.version() ?? "unknown"}`,
    close: async () => {
      await context.close();
    },
  };
};

const connectMarionette = async (
  port: number,
  firefox: ChildProcess,
  timeoutMs: number,
): Promise<Socket> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && firefox.exitCode === null && firefox.signalCode === null) {
    const socket = connect(port, "127.0.0.1");
    try {
      await once(socket, "connect");
      return socket;
    } catch {
      socket.destroy();
      await delay(200);
    }
  }
  throw new Error("Firefox did not open its Marionette port");
};

const takeMessage = (buffer: Buffer): undefined | { message: unknown; rest: Buffer } => {
  const colon = buffer.indexOf(":");
  const end = colon + 1 + Number(buffer.subarray(0, Math.max(colon, 0)).toString());
  return colon === -1 || buffer.length < end
    ? undefined
    : {
        message: JSON.parse(buffer.subarray(colon + 1, end).toString()),
        rest: buffer.subarray(end),
      };
};

/** Messages are `<byte length>:<JSON>`. The first one is a greeting, the rest answer commands. */
const readMessages = async function* (socket: Socket): AsyncGenerator<unknown, void, undefined> {
  let buffer: Buffer = Buffer.alloc(0);
  for await (const chunk of socket) {
    buffer = Buffer.concat([buffer, chunk as Buffer]);
    let next = takeMessage(buffer);
    while (next !== undefined) {
      yield next.message;
      buffer = next.rest;
      next = takeMessage(buffer);
    }
  }
};

const nextMessage = async (
  messages: AsyncGenerator<unknown, void, undefined>,
  socket: Socket,
  timeoutMs: number,
): Promise<unknown> => {
  const onTimeout = (): void => {
    socket.destroy(new Error(`Marionette did not answer within ${timeoutMs} ms`));
  };
  socket.setTimeout(timeoutMs, onTimeout);
  try {
    const result = await messages.next();
    if (result.done === true) {
      throw new Error("Marionette closed the connection unexpectedly");
    }
    return result.value;
  } finally {
    socket.setTimeout(0);
    socket.off("timeout", onTimeout);
  }
};

/** Connects to Marionette and bounds both the greeting and each command reply with a socket timeout. */
export const openMarionette = async (
  port: number,
  firefox: ChildProcess,
  timeoutMs: number = MARIONETTE_TIMEOUT_MS,
): Promise<MarionetteClient> => {
  const socket = await connectMarionette(port, firefox, timeoutMs);
  try {
    const messages = readMessages(socket);
    await nextMessage(messages, socket, timeoutMs);
    const command = async (name: string, parameters: object): Promise<unknown> => {
      const message = JSON.stringify([0, 1, name, parameters]);
      socket.write(`${Buffer.byteLength(message)}:${message}`);
      const reply = (await nextMessage(messages, socket, timeoutMs)) as unknown[];
      const error = reply[2];
      if (error !== null) {
        throw new Error(`${name}: ${JSON.stringify(error)}`);
      }
      return reply[3];
    };
    return {
      command,
      close: () => {
        socket.destroy();
      },
    };
  } catch (error) {
    socket.destroy();
    throw error;
  }
};

/**
Mozilla turns Happy Eyeballs on for release users through a remote rollout, so a profile gets it
only after the browser has been online. The test sets it explicitly and changes nothing else.
*/
const preferences = (port: number, hasHappyEyeballs: boolean): string =>
  Object.entries({
    "marionette.port": port,
    "remote.prefs.recommended": false,
    "network.http.happy_eyeballs_enabled": hasHappyEyeballs,
  })
    .map(([name, value]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});\n`)
    .join("");

export type FirefoxCertificate = { readonly pem: string; readonly ports: readonly number[] };

/** `acceptInsecureCerts` does not reach requests of extension pages, so add exceptions by hand. */
const TRUST_CERTIFICATE = `
  const [pem, ports] = arguments;
  const certificate = Cc["@mozilla.org/security/x509certdb;1"]
    .getService(Ci.nsIX509CertDB)
    .constructX509FromBase64(pem.replace(/-----[^-]+-----|\\s/g, ""));
  const overrides = Cc["@mozilla.org/security/certoverride;1"].getService(Ci.nsICertOverrideService);
  for (const port of ports) {
    overrides.rememberValidityOverride("127.0.0.1", port, {}, certificate, true);
  }
`;

/** Drives a stock Firefox through Marionette, because Playwright's build cannot load extensions. */
export const launchFirefox = async (
  binary: string,
  {
    extension,
    profile,
    port,
    certificate,
    hasHappyEyeballs,
  }: {
    extension: string;
    profile: string;
    port: number;
    certificate: FirefoxCertificate;
    hasHappyEyeballs: boolean;
  },
): Promise<RunningBrowser> => {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- The profile is a temporary directory created by the test.
  await writeFile(path.join(profile, "user.js"), preferences(port, hasHappyEyeballs));
  const firefox = spawn(binary, ["--headless", "--marionette", "--profile", profile], {
    stdio: "ignore",
    // Newer versions let Marionette run privileged scripts only with this variable.
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
  });
  await once(firefox, "spawn");
  let marionette: MarionetteClient | undefined;
  const close = async (): Promise<void> => {
    marionette?.close();
    if (firefox.pid === undefined || firefox.exitCode !== null || firefox.signalCode !== null) {
      return;
    }
    firefox.kill();
    await once(firefox, "exit");
  };
  try {
    marionette = await openMarionette(port, firefox);
    const session = (await marionette.command("WebDriver:NewSession", {})) as {
      capabilities: { browserVersion: string };
    };
    await marionette.command("Marionette:SetContext", { value: "chrome" });
    await marionette.command("WebDriver:ExecuteScript", {
      script: TRUST_CERTIFICATE,
      args: [certificate.pem, certificate.ports],
    });
    await marionette.command("Addon:Install", { path: extension, temporary: true });
    return { version: `Firefox ${session.capabilities.browserVersion}`, close };
  } catch (error) {
    await close();
    throw error;
  }
};
