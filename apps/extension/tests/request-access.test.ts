import { expect, test, vi } from "vitest";

import { requestHostAccess } from "../src/permissions/request-access.ts";

test("the browser is asked before the call returns", async () => {
  const permissions = { request: vi.fn<() => Promise<boolean>>().mockResolvedValue(true) };
  const answer = requestHostAccess({ permissions }, "https://judge.example/*");
  expect(permissions.request).toHaveBeenCalledExactlyOnceWith({
    origins: ["https://judge.example/*"],
  });
  await expect(answer).resolves.toBe("granted");
});
