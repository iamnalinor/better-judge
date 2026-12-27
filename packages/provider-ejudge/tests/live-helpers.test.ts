import { type AddressInfo, connect, createServer, type Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { limitedStand } from "./live/limited-stand.ts";
import { lostConnectionProxy } from "./live/lost-connection.ts";

const { execFileMock } = vi.hoisted(() => ({
  execFileMock:
    vi.fn<(file: string, args: readonly string[]) => { stdout: string; stderr: string }>(),
}));

vi.mock("node:child_process", async () => {
  const { promisify } = await import("node:util");
  return { execFile: Object.assign(vi.fn(), { [promisify.custom]: execFileMock }) };
});

afterEach(() => {
  execFileMock.mockReset();
});

/** Answers Docker commands by their name and records the arguments of each call. */
function fakeDocker(replies: Readonly<Record<string, string>>) {
  const calls: (readonly string[])[] = [];
  execFileMock.mockImplementation((_file, args) => {
    calls.push(args);
    return { stdout: replies[args[0] ?? ""] ?? "", stderr: "" };
  });
  return calls;
}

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
    const calls = fakeDocker({ run: "container-123\n", inspect: "true unhealthy\n" });
    await expect(limitedStand("better-judge-ejudge:3.14.0")).rejects.toThrow(
      "Limited stand did not become healthy (true unhealthy)",
    );
    expect(calls.map((args) => args[0])).toEqual(["run", "inspect", "rm"]);
    expect(calls.at(-1)).toEqual(["rm", "-f", "container-123"]);
  });

  it("waits for healthy readiness before patching serve.cfg deadlines", async () => {
    const calls = fakeDocker({
      run: "container-456\n",
      inspect: "true healthy\n",
      exec: "1700000000\n",
      port: "127.0.0.1:41234\n",
    });
    const stand = await limitedStand("better-judge-ejudge:3.14.0");
    expect(calls.map((args) => args[0])).toEqual(["run", "inspect", "exec", "port"]);
    expect(stand.base).toBe("http://127.0.0.1:41234");
    expect(stand.deadline).toBe(1_700_000_030_000);
    expect(stand.finish).toBe(1_700_000_045_000);
    await stand.remove();
    expect(calls.map((args) => args[0])).toEqual(["run", "inspect", "exec", "port", "rm"]);
  });
});
