import { expect, it, vi } from "vitest";

import type { Transport } from "@better-judge/contract";

import { createEjudgeProvider } from "../src/index.ts";

const instance = { origin: "https://judge.example", entryPath: "/cgi-bin/new-client" };
const credentials = { login: "student", password: "fixture" };
const login = {
  ok: true,
  result: { SID: "aaaaaaaaaaaaaaaa", EJSID: "bbbbbbbbbbbbbbbb", user_id: 2, user_login: "student" },
};

it("accepts the exact malformed empty registration catalog without another request", async () => {
  const send = vi
    .fn<Transport["send"]>()
    .mockResolvedValueOnce(Response.json(login))
    .mockResolvedValueOnce(new Response('{\n  "ok": true,\n  "result": {\n}\n'));
  const provider = createEjudgeProvider({ transport: { kind: "fetch", send } });
  const account = await provider.account.login(instance, credentials);

  await expect(account.catalog.load()).resolves.toEqual([]);
  expect(send).toHaveBeenCalledTimes(2);
  const [request] = send.mock.calls[0] ?? [];
  expect(request?.url).toBe("https://judge.example/cgi-bin/new-register");
  expect(request?.body?.has("contest_id")).toBe(false);
});

it("rejects a truncated nonempty catalog and releases the unaccepted account", async () => {
  const send = vi
    .fn<Transport["send"]>()
    .mockResolvedValueOnce(Response.json(login))
    .mockResolvedValueOnce(new Response('{"ok":true,"result":{"contests":[{"id":10,"name":"X"}]'))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  const provider = createEjudgeProvider({ transport: { kind: "fetch", send } });

  await expect(provider.account.login(instance, credentials)).rejects.toMatchObject({
    kind: "protocol",
  });
  expect(send.mock.calls.map(([request]) => request.body?.get("action"))).toEqual([
    "login-json",
    "user-contests-json",
    "logout",
  ]);
});
