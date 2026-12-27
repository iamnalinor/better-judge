import type { ChildProcess } from "node:child_process";

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { launchFirefox, openMarionette } from "./support/launch.ts";

describe("Firefox launcher", () => {
  it("rejects cleanly when the browser binary does not exist", async () => {
    const profile = await mkdtemp(path.join(tmpdir(), "bj-launch-test-"));
    try {
      await expect(
        launchFirefox("/nonexistent-better-judge-firefox-binary", {
          extension: profile,
          profile,
          port: 1,
          certificate: { pem: "", ports: [] },
          hasHappyEyeballs: true,
        }),
      ).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      await rm(profile, { recursive: true, force: true });
    }
  });

  it("times out when Marionette accepts a socket and stays silent", async () => {
    const sockets = new Set<Socket>();
    const server = createServer((socket) => {
      sockets.add(socket);
    }).listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("Missing TCP test port");
    }
    const runningProcess = { exitCode: null, signalCode: null } as unknown as ChildProcess;
    try {
      await expect(openMarionette(address.port, runningProcess, 50)).rejects.toThrow(
        "Marionette did not answer within 50 ms",
      );
    } finally {
      for (const socket of sockets) {
        socket.destroy();
      }
      server.close();
    }
  });

  it("times out when Marionette greets but never answers a command", async () => {
    const sockets = new Set<Socket>();
    const server = createServer((socket) => {
      sockets.add(socket);
      const greeting = JSON.stringify({ applicationType: "gecko", marionetteProtocol: 3 });
      socket.write(`${Buffer.byteLength(greeting)}:${greeting}`);
    }).listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("Missing TCP test port");
    }
    const runningProcess = { exitCode: null, signalCode: null } as unknown as ChildProcess;
    try {
      const client = await openMarionette(address.port, runningProcess, 50);
      try {
        await expect(client.command("WebDriver:NewSession", {})).rejects.toThrow(
          "Marionette did not answer within 50 ms",
        );
      } finally {
        client.close();
      }
    } finally {
      for (const socket of sockets) {
        socket.destroy();
      }
      server.close();
    }
  });
});
