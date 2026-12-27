import { expect, test, vi } from "vitest";

import { createExtTransport } from "../src/index.ts";

test("the framed transport sends only the origin to install rules", async () => {
  const installConnectionRules = vi
    .fn<(origin: string) => Promise<void>>()
    .mockRejectedValue(new Error("quota"));
  const transport = createExtTransport({
    api: {
      permissions: { contains: async () => await Promise.resolve(true) },
      installConnectionRules,
    },
    extensionOrigin: "moz-extension://internal",
  });
  await expect(
    transport.send({ url: "https://judge.example/new-client?SID=test", method: "GET" }),
  ).rejects.toMatchObject({
    code: "connection_rule",
    uiDiagnostic: expect.stringContaining("quota"),
  });
  expect(installConnectionRules).toHaveBeenCalledWith("https://judge.example");
});
