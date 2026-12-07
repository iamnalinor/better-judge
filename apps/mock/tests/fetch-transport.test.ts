import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, it } from "vitest";

import { createFetchTransport } from "../src/fetch-transport.ts";

const withSlowResponse = async (
  test: (url: string, headersSent: Promise<true>) => Promise<void>,
): Promise<void> => {
  const headers = Promise.withResolvers<true>();
  const server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/plain" });
    res.write("first ");
    headers.resolve(true);
    const timer = setTimeout(() => {
      res.end("last");
    }, 750);
    res.on("close", () => {
      clearTimeout(timer);
    });
  });
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("Missing HTTP test port");
    }
    await test(`http://127.0.0.1:${address.port}/`, headers.promise);
  } finally {
    server.closeAllConnections();
    server.close();
  }
};

describe("fetch transport response deadlines", () => {
  it("times out even after headers and a partial response have arrived", async () => {
    await withSlowResponse(async (url, headersSent) => {
      await Promise.all([
        expect(async () => {
          const response = await createFetchTransport().send({
            method: "GET",
            url,
            timeoutMs: 350,
          });
          await response.text();
        }).rejects.toMatchObject({ kind: "timeout" }),
        headersSent,
      ]);
    });
  });

  it("cancels a pending byte response after the headers have arrived", async () => {
    await withSlowResponse(async (url, headersSent) => {
      const caller = new AbortController();
      await Promise.all([
        expect(async () => {
          const response = await createFetchTransport().send({ method: "GET", url }, caller.signal);
          await response.bytes();
        }).rejects.toMatchObject({ name: "AbortError" }),
        (async () => {
          await headersSent;
          await delay(50);
          caller.abort();
        })(),
      ]);
    });
  });
});
