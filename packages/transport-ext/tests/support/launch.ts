import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { connect, type Socket } from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

export type RunningBrowser = { readonly version: string; readonly close: () => Promise<void> };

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

const connectMarionette = async (port: number, firefox: ChildProcess): Promise<Socket> => {
  for (let attempt = 0; attempt < 150 && firefox.exitCode === null; attempt++) {
    const socket = connect(port, "127.0.0.1");
    try {
      await once(socket, "connect");
      return socket;
    } catch {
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
  const close = async (): Promise<void> => {
    if (!(firefox.exitCode === null && firefox.signalCode === null)) {
      return;
    }

    firefox.kill();
    await once(firefox, "exit");
  };
  try {
    const socket = await connectMarionette(port, firefox);
    const messages = readMessages(socket);
    await messages.next();
    const command = async (name: string, parameters: object): Promise<unknown> => {
      const message = JSON.stringify([0, 1, name, parameters]);
      socket.write(`${Buffer.byteLength(message)}:${message}`);
      const reply = (await messages.next()).value as unknown[];
      const error = reply[2];
      if (error !== null) {
        throw new Error(`${name}: ${JSON.stringify(error)}`);
      }
      return reply[3];
    };
    const session = (await command("WebDriver:NewSession", {})) as {
      capabilities: { browserVersion: string };
    };
    await command("Marionette:SetContext", { value: "chrome" });
    await command("WebDriver:ExecuteScript", {
      script: TRUST_CERTIFICATE,
      args: [certificate.pem, certificate.ports],
    });
    await command("Addon:Install", { path: extension, temporary: true });
    return { version: `Firefox ${session.capabilities.browserVersion}`, close };
  } catch (error) {
    await close();
    throw error;
  }
};
