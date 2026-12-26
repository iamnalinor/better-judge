import { Buffer } from "node:buffer";
import { once } from "node:events";
import { connect, type Socket } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const open: (port: number) => Promise<Socket> = async (port) => {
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

/** Marionette frames every message as `<byte length>:<JSON>`. */
export const connectMarionette: (
  port: number,
) => Promise<(name: string, parameters?: object) => Promise<unknown>> = async (port) => {
  const socket = await open(port);
  const pending = new Map<unknown, PromiseWithResolvers<unknown>>();
  let received = Buffer.alloc(0);
  let lastId = 0;
  const settle: (message: unknown) => void = (message) => {
    // The greeting is not a response.
    if (!Array.isArray(message)) {
      return;
    }
    const [, id, error, value] = message as unknown[];
    const waiting = pending.get(id);
    pending.delete(id);
    if (error === null) {
      waiting?.resolve(value);
    } else {
      waiting?.reject(new Error(JSON.stringify(error).slice(0, 300)));
    }
  };
  const hasReadFrame = () => {
    const colon = received.indexOf(":");
    const end = colon + 1 + Number(received.toString("latin1", 0, Math.max(colon, 0)));
    if (colon === -1 || received.length < end) {
      return false;
    }
    settle(JSON.parse(received.toString("utf8", colon + 1, end)));
    received = received.subarray(end);
    return true;
  };
  socket.on("data", (chunk) => {
    received = Buffer.concat([received, Buffer.from(chunk)]);
    while (hasReadFrame()) {
      // Every pass handles one message.
    }
  });
  socket.on("error", () => undefined);
  return async (name, parameters = {}) => {
    lastId += 1;
    const reply: PromiseWithResolvers<unknown> = Promise.withResolvers();
    pending.set(lastId, reply);
    const message = JSON.stringify([0, lastId, name, parameters]);
    socket.write(`${Buffer.byteLength(message)}:${message}`);
    return await reply.promise;
  };
};
