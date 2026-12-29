import { spawn } from "node:child_process";
import { once } from "node:events";
import { connect, createServer, type Socket } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";

/** `BJ_HEADED=1` shows the window. Tests that use the real mouse need it. */
export const isHeaded = process.env["BJ_HEADED"] === "1";

type Pending = PromiseWithResolvers<unknown>;
export type Command = (name: string, parameters?: object) => Promise<unknown>;

const response = z.tuple([z.literal(1), z.number(), z.unknown(), z.unknown()]);

export const freePort = async (): Promise<number> => {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = z.object({ port: z.number() }).parse(server.address());
  server.close();
  return port;
};

const connectTo = async (port: number): Promise<Socket> => {
  for (let attempt = 0; attempt < 150; attempt += 1) {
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

const settle = (message: unknown, pending: Map<number, Pending>): void => {
  // The greeting is not a response.
  const parsed = response.safeParse(message);
  if (!parsed.success) {
    return;
  }
  const [, id, error, value] = parsed.data;
  const waiting = pending.get(id);
  pending.delete(id);
  if (error === null) {
    waiting?.resolve(value);
  } else {
    waiting?.reject(new Error(JSON.stringify(error).slice(0, 500)));
  }
};

/** Marionette frames every message as `<byte length>:<JSON>`. */
const createCommand = (socket: Socket): Command => {
  const pending = new Map<number, Pending>();
  let received = Buffer.alloc(0);
  let lastId = 0;
  socket.on("data", (chunk) => {
    received = Buffer.concat([received, Buffer.from(chunk)]);
    let start = received.indexOf(":") + 1;
    let end = start + Number(received.toString("latin1", 0, Math.max(start - 1, 0)));
    while (start > 0 && received.length >= end) {
      settle(JSON.parse(received.toString("utf8", start, end)), pending);
      received = received.subarray(end);
      start = received.indexOf(":") + 1;
      end = start + Number(received.toString("latin1", 0, Math.max(start - 1, 0)));
    }
  });
  return async (name, parameters = {}) => {
    lastId += 1;
    const reply = Promise.withResolvers<unknown>();
    pending.set(lastId, reply);
    const message = JSON.stringify([0, lastId, name, parameters]);
    socket.write(`${Buffer.byteLength(message)}:${message}`);
    return await reply.promise;
  };
};

/** Starts an ordinary Firefox: the build Playwright ships cannot load extensions. */
export const startFirefox = async (
  profile: string,
  port: number,
  shouldKeepBeforeUnload: boolean,
) => {
  const firefox = spawn(
    process.env["BJ_FIREFOX"] ?? "firefox",
    [
      ...(isHeaded ? [] : ["--headless"]),
      "--remote-allow-system-access",
      "--marionette",
      ...(shouldKeepBeforeUnload ? ["--remote-debugging-port=0"] : []),
      "--profile",
      profile,
    ],
    {
      stdio: "ignore",
      env: { ...process.env, HOME: profile, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
    },
  );
  const exited = once(firefox, "exit");
  const close = async (): Promise<void> => {
    firefox.kill();
    await exited;
  };
  try {
    const command = createCommand(await connectTo(port));
    // Classic Marionette accepts beforeunload even for reloads started by the page.
    // Upgrade this session to BiDi and leave the real prompt open for DismissAlert.
    await command(
      "WebDriver:NewSession",
      shouldKeepBeforeUnload
        ? { webSocketUrl: true, unhandledPromptBehavior: { beforeUnload: "ignore" } }
        : {},
    );
    return { command, close };
  } catch (error) {
    await close();
    throw error;
  }
};

/**
Mozilla turns Happy Eyeballs on for release users through a remote rollout. With it Firefox repeats
a dropped POST, so the tests always set it. See packages/transport-ext/src/connection-rule.ts.
*/
export const preferences = (port: number, isStrict: boolean): string =>
  Object.entries({
    ...(isStrict && { "browser.contentblocking.category": "strict" }),
    "marionette.port": port,
    "intl.accept_languages": "ru-RU, ru",
    "remote.prefs.recommended": false,
    "network.http.happy_eyeballs_enabled": true,
    // Windows of the first run and of the updater would cover the popup.
    "app.update.disabledForTesting": true,
    "browser.aboutwelcome.enabled": false,
    "browser.preonboarding.enabled": false,
    "browser.startup.homepage_override.mstone": "ignore",
    "datareporting.policy.dataSubmissionPolicyBypassNotification": true,
    "termsofuse.bypassNotification": true,
  })
    .map(([name, setting]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(setting)});\n`)
    .join("");
