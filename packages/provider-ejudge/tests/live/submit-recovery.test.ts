import { JSDOM } from "jsdom";
import { env } from "node:process";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { languageId, problemId, type Transport } from "@better-judge/contract";

// eslint-disable-next-line import-x/no-relative-packages -- The Docker seed owns the live stand manifest.
import manifest from "../../../../docker/ejudge/seed/manifest.json";
import { createEjudgeProvider } from "../../src/index.ts";
import { lostConnectionProxy } from "./lost-connection.ts";

beforeAll(() => {
  const dom = new JSDOM();
  vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("DOMParser", dom.window.DOMParser);
  return () => {
    dom.window.close();
    vi.unstubAllGlobals();
  };
});

const [full, minimal] = manifest.contests;
const bob = manifest.users.find((user) => user.login === "bj-bob");
const python = manifest.languages.find((language) => language.shortName === "python3");
if (full === undefined || minimal === undefined || bob === undefined || python === undefined) {
  throw new Error("Missing participant seed");
}
const credentials = bob;
const problem = problemId("1");
const solution = () => ({
  problemId: problem,
  languageId: languageId(python.id),
  source: `print(sum(map(int, input().split())))  # проверка ${crypto.randomUUID()}\r\n`,
});
const repeated = "Такое же решение уже отправлено раньше, повторная посылка не создана";

const transport: Transport = {
  kind: "fetch",
  send: async (req, signal) => {
    const response = await fetch(req.url, {
      method: req.method,
      ...(req.body !== undefined && { body: req.body }),
      signal: signal ?? AbortSignal.timeout(10_000),
      redirect: "manual",
    });
    return {
      status: response.status,
      url: req.url,
      headers: response.headers,
      text: async () => await response.text(),
      bytes: async () => new Uint8Array(await response.arrayBuffer()),
    };
  },
};

async function participant(base: string, contestId: string) {
  const { hostname, port } = new URL(base);
  if (hostname !== "127.0.0.1") {
    throw new Error("Live tests require a loopback stand");
  }
  const proxy = await lostConnectionProxy(Number(port));
  const instance = { origin: proxy.origin, entryPath: "/cgi-bin/new-client" };
  const session = await createEjudgeProvider({ transport }).login(
    { instance, contestId },
    credentials,
  );
  return {
    proxy,
    session,
    ids: async () => (await session.runs({ problemId: problem })).map((run) => run.id),
    close: async () => {
      await session.logout();
      proxy.close();
    },
  };
}

describe.each([
  { version: "v3.10.3", base: env["EJ_BASE_3_10_3"] },
  { version: "v3.14.0", base: env["EJ_BASE_3_14_0"] },
])("a lost submission receipt on $version", ({ base }) => {
  it.skipIf(base === undefined).each([
    ["drop", 1],
    ["repeat", 2],
  ] as const)(
    "finds the only run after %s",
    async (fault, copies) => {
      const { proxy, session, ids, close } = await participant(base ?? "", full.id);
      try {
        const before = await ids();
        const input = solution();
        proxy.failNext(fault);
        const { runId } = await session.submit(input);
        expect(proxy.submissions).toHaveLength(copies);
        expect(proxy.submissions[0]).toMatch(/"run_id"\s*:\s*\d/u);
        expect(proxy.submissions.slice(1).join("")).toMatch(
          fault === "repeat" ? /ERR_DUPLICATE_SUBMIT/u : /^$/u,
        );
        expect(before).not.toContain(runId);
        expect((await ids()).filter((id) => !before.includes(id))).toEqual([runId]);
        expect((await session.run(runId)).source).toBe(input.source);
        // A repeat by the participant names no run, although the recovered one is seconds old.
        await expect(session.submit(input)).rejects.toMatchObject({ userMessage: repeated });
        expect(await ids()).toHaveLength(before.length + 1);
      } finally {
        await close();
      }
    },
    30_000,
  );

  it.skipIf(base === undefined)(
    "tells an earlier run of another session from a new one",
    async () => {
      const first = await participant(base ?? "", full.id);
      const second = await participant(base ?? "", full.id);
      try {
        const input = solution();
        const old = await first.session.submit(input);
        await new Promise((resolve) => setTimeout(resolve, 2100));
        await expect(second.session.submit(input)).rejects.toMatchObject({
          message: "protocol (ERR_DUPLICATE_SUBMIT)",
          userMessage: repeated,
        });
        await second.session.submit(solution());
        const before = await second.ids();
        second.proxy.failNext("drop");
        const { runId } = await second.session.submit(input);
        expect(runId).not.toBe(old.runId);
        expect((await second.ids()).filter((id) => !before.includes(id))).toEqual([runId]);
      } finally {
        await Promise.all([first.close(), second.close()]);
      }
    },
    30_000,
  );

  it.skipIf(base === undefined)(
    "does not guess when the contest hides sources",
    async () => {
      const { proxy, session, ids, close } = await participant(base ?? "", minimal.id);
      try {
        const before = await ids();
        proxy.failNext("drop");
        await expect(session.submit(solution())).rejects.toMatchObject({
          kind: "submitOutcomeUnknown",
        });
        proxy.failNext("repeat");
        await expect(session.submit(solution())).rejects.toMatchObject({
          message: "protocol (ERR_DUPLICATE_SUBMIT)",
          userMessage: "Такое же решение уже есть на сервере. Проверь список посылок.",
        });
        expect(await ids()).toHaveLength(before.length + 2);
      } finally {
        await close();
      }
    },
    30_000,
  );
});
