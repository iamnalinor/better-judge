// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

import type { Transport } from "@better-judge/contract";

import { createLazyEjudgeProvider } from "../src/lazy-ejudge-provider.ts";

const instance = { origin: "https://judge.invalid", entryPath: "/cgi-bin/new-client" };
const ref = { instance, contestId: "1" };

it("shares the eJudge profile across requests and restores the session saved at login", async () => {
  const pair = { SID: "aaaaaaaaaaaaaaaa", EJSID: "bbbbbbbbbbbbbbbb" };
  const status = () =>
    Response.json({ ok: true, result: { contest: { id: 1, is_started: false } } });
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
    .mockResolvedValueOnce(new Response('<a href="?contest_id=1">Contest</a>'))
    .mockResolvedValueOnce(
      Response.json({
        ok: true,
        result: { ...pair, user_id: 7, user_login: "student", contest_id: 1 },
      }),
    )
    .mockResolvedValueOnce(status())
    .mockResolvedValueOnce(status());
  const rememberSession = vi.fn();
  const provider = createLazyEjudgeProvider({
    transport: { kind: "fetch", send },
    rememberSession,
  });

  expect(send).not.toHaveBeenCalled();
  await provider.contestInfo(ref);
  await expect(provider.probe(instance)).resolves.toMatchObject({
    contentType: "yes",
    contestList: "yes",
  });
  const { user } = await provider.login(ref, { login: "student", password: "example" });
  const snapshot = { ref, user, pair };
  await expect(provider.restoreSession(snapshot)).resolves.toMatchObject({ ref, user });
  expect(rememberSession).toHaveBeenCalledExactlyOnceWith(snapshot);
});
