// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

import type { Transport } from "@better-judge/contract";

import { createLazyEjudgeProvider } from "../src/lazy-ejudge-provider.ts";

const instance = { origin: "https://judge.invalid", entryPath: "/cgi-bin/new-client" };
const ref = { instance, contestId: "1" };

it("shares the eJudge profile across anonymous requests", async () => {
  const send = vi
    .fn<Transport["send"]>()
    .mockResolvedValueOnce(
      Response.json({
        ok: true,
        action: "contest-info-json",
        server_time: 12,
        result: { contest_id: 1 },
      }),
    )
    .mockResolvedValueOnce(new Response('<a href="?contest_id=1">Contest</a>'));
  const provider = createLazyEjudgeProvider({
    transport: { kind: "fetch", send },
  });

  expect(send).not.toHaveBeenCalled();
  await provider.contestInfo(ref);
  await expect(provider.probe(instance)).resolves.toMatchObject({
    contentType: "yes",
    contestList: "yes",
  });
});
