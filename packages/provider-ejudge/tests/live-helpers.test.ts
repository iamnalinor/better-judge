import { type AddressInfo, connect, createServer, type Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { limitedStand } from "./live/limited-stand.ts";
import { lostConnectionProxy } from "./live/lost-connection.ts";

const { execFileMock } = vi.hoisted(() => ({
  execFileMock: vi.fn(),
}));

vi.mock("node:child_process", () => ({
  execFile: (...args: unknown[]) => execFileMock(...args),
}));

afterEach(() => {
  execFileMock.mockReset();
});

async function listen(handler: (socket: Socket) => void) {
  const accepted = new Set<Socket>();
  const server = createServer((socket) => {
    accepted.add(socket);
    socket.once("close", () => {
      accepted.delete(socket);
    });
    handler(socket);
  });
  const { promise, resolve, reject } = Promise.withResolvers<undefined>();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    server.off("error", reject);
    resolve(undefined);
  });
  await promise;
  const { port } = server.address() as AddressInfo;
  return {
    port,
    close: () => {
      for (const socket of accepted) {
        socket.destroy();
      }
      server.close();
    },
  };
}

describe("live recovery helpers", () => {
  it("records sanitized upstream errors without leaking traffic and closes active sockets", async () => {
    const stalled = await listen(() => undefined);
    const proxy = await lostConnectionProxy(stalled.port, { exchangeTimeoutMs: 80 });
    try {
      await expect(
        fetch(`${proxy.origin}/cgi-bin/new-client`, {
          method: "POST",
          body: "secret-payload-body",
        }),
      ).rejects.toThrow();
      expect(proxy.errors).toHaveLength(1);
      expect(proxy.errors[0]).toContain("Upstream exchange timed out");
      expect(proxy.errors[0]).not.toContain("secret-payload-body");

      const proxyPort = Number(new URL(proxy.origin).port);
      const clientSocket = connect(proxyPort, "127.0.0.1");
      const closed = Promise.withResolvers<undefined>();
      clientSocket.once("close", () => {
        closed.resolve(undefined);
      });
      await new Promise((resolve) => {
        clientSocket.once("connect", resolve);
      });
      proxy.close();
      await closed.promise;
    } finally {
      proxy.close();
      stalled.close();
    }
  });

  it("removes the limited stand container immediately when it becomes unhealthy", async () => {
    const calls: (readonly string[])[] = [];
    execFileMock.mockImplementation(
      (
        _file: string,
        args: readonly string[],
        _options: unknown,
        callback: (error: Error | null, result: { stdout: string; stderr: string }) => void,
      ) => {
        calls.push(args);
        if (args[0] === "run") {
          callback(null, { stdout: "container-123\n", stderr: "" });
          return;
        }
        if (args[0] === "inspect") {
          callback(null, { stdout: "true unhealthy\n", stderr: "" });
          return;
        }
        callback(null, { stdout: "", stderr: "" });
      },
    );
    await expect(limitedStand("better-judge-ejudge:3.14.0")).rejects.toThrow(
      "Limited stand did not become healthy (true unhealthy)",
    );
    expect(calls.map((args) => args[0])).toEqual(["run", "inspect", "rm"]);
    expect(calls.at(-1)).toEqual(["rm", "-f", "container-123"]);
  });

  it("waits for healthy readiness before patching serve.cfg deadlines", async () => {
    const order: string[] = [];
    execFileMock.mockImplementation(
      (
        _file: string,
        args: readonly string[],
        _options: unknown,
        callback: (error: Error | null, result: { stdout: string; stderr: string }) => void,
      ) => {
        order.push(args[0] ?? "");
        if (args[0] === "run") {
          callback(null, { stdout: "container-456\n", stderr: "" });
          return;
        }
        if (args[0] === "inspect") {
          callback(null, { stdout: "true healthy\n", stderr: "" });
          return;
        }
        if (args[0] === "exec") {
          callback(null, { stdout: "1700000000\n", stderr: "" });
          return;
        }
        if (args[0] === "port") {
          callback(null, { stdout: "127.0.0.1:41234\n", stderr: "" });
          return;
        }
        callback(null, { stdout: "", stderr: "" });
      },
    );
    const stand = await limitedStand("better-judge-ejudge:3.14.0");
    expect(order).toEqual(["run", "inspect", "exec", "port"]);
    expect(stand.base).toBe("http://127.0.0.1:41234");
    expect(stand.deadline).toBe(1_700_000_030_000);
    expect(stand.finish).toBe(1_700_000_045_000);
    await stand.remove();
    expect(order).toEqual(["run", "inspect", "exec", "port", "rm"]);
  });
});
