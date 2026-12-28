import { JSDOM } from "jsdom";
import { env } from "node:process";
import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  type ClarificationTime,
  languageId,
  problemId,
  type Transport,
} from "@better-judge/contract";

// eslint-disable-next-line import-x/no-relative-packages -- The Docker seed owns the live stand manifest.
import manifest from "../../../../docker/ejudge/seed/manifest.json";
import { createEjudgeProvider } from "../../src/index.ts";

beforeAll(() => {
  const dom = new JSDOM();
  vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("DOMParser", dom.window.DOMParser);
  return () => {
    dom.window.close();
    vi.unstubAllGlobals();
  };
});
const targets = [
  { version: "v3.10.3", base: env["EJ_BASE_3_10_3"] },
  { version: "v3.14.0", base: env["EJ_BASE_3_14_0"] },
] as const;
// The stand is recreated per mode; unset means the default closed selection.
const select = (env["EJ_CONTEST_SELECT"] ?? "no") === "yes" ? "yes" : "no";
const [full, minimal] = manifest.contests;
const alice = manifest.users.find((user) => user.login === "bj-alice");
const bob = manifest.users.find((user) => user.login === "bj-bob");
const python = manifest.languages.find((language) => language.shortName === "python3");
if (
  full === undefined ||
  minimal === undefined ||
  alice === undefined ||
  bob === undefined ||
  python === undefined
) {
  throw new Error("Missing legacy seed");
}
const problemA = full.problems.find((entry) => entry.shortName === "A");
if (problemA === undefined) {
  throw new Error("Missing problem A");
}
const fullContest = full;
const minimalContestId = minimal.id;
const problemAId = problemA.id;
const aliceLogin = alice;
const bobLogin = bob;
const pythonId = languageId(python.id);
const sum = "print(sum(map(int,input().split())))\n";

function isValidTime(time: ClarificationTime): boolean {
  // The seeded contests start in 2000. Wall-clock strings carry no offset.
  return time.sentAt === undefined
    ? /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/u.test(time.serverTime.text)
    : time.sentAt > Date.UTC(2000, 0, 1) && time.sentAt < Date.now() + 60_000;
}

function instanceOf(base: string) {
  const url = new URL(base);
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
    throw new Error("Live tests require a loopback stand");
  }
  return {
    origin: url.origin,
    entryPath: url.pathname === "/" ? "/cgi-bin/new-client" : url.pathname,
  };
}

function transport(countStandings?: () => void): Transport {
  return {
    kind: "fetch",
    send: async (req, signal) => {
      const init: RequestInit = {
        method: req.method,
        ...(req.body !== undefined && { body: req.body }),
        ...(req.headers !== undefined && { headers: req.headers }),
        signal: signal ?? AbortSignal.timeout(10_000),
        redirect: "manual",
        credentials: "omit",
      };
      if (req.body instanceof URLSearchParams && req.body.get("action") === "standings") {
        countStandings?.();
      }
      const res = await fetch(new Request(req.url, init));
      const url = new URL(res.url);
      return {
        status: res.status,
        url: url.origin + url.pathname,
        headers: res.headers,
        text: async () => await res.text(),
        bytes: async () => new Uint8Array(await res.arrayBuffer()),
      };
    },
  };
}

async function poll<T>(deadline: number, read: () => Promise<T>, isFinal: (value: T) => boolean) {
  while (Date.now() < deadline) {
    const value = await read();
    if (isFinal(value)) {
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Judge did not finish in time");
}

/** eJudge prefixes the stored subject with the problem's short name. */
async function seedClars(base: string, markers: readonly string[]): Promise<void> {
  const entry = `${instanceOf(base).origin}${instanceOf(base).entryPath}`;
  const login = new URLSearchParams({
    action: "login-json",
    json: "1",
    contest_id: fullContest.id,
    login: aliceLogin.login,
    password: aliceLogin.password,
  });
  const opened = await fetch(
    new Request(entry, { method: "POST", body: login, redirect: "manual" }),
  );
  const reply: unknown = await opened.json();
  const result =
    typeof reply === "object" && reply !== null && "result" in reply ? reply.result : undefined;
  if (typeof result !== "object" || result === null) {
    throw new TypeError("Seed clar login failed");
  }
  const { SID, EJSID } = result as Record<string, unknown>;
  if (typeof SID !== "string" || typeof EJSID !== "string") {
    throw new TypeError("Seed clar login returned no session pair");
  }
  const send = async (action: string, params?: Record<string, string>) =>
    await fetch(entry, {
      method: "POST",
      body: new URLSearchParams({ ...params, action, json: "1", SID, EJSID }),
      redirect: "manual",
    });
  try {
    for (const subject of markers) {
      const submitted = await send("submit-clar", {
        subject,
        text: "May submissions print extra newlines?",
        prob_id: problemAId,
      });
      await submitted.blob();
    }
  } finally {
    await (await send("logout")).blob();
  }
}

for (const { version, base } of targets) {
  describe.skipIf(base === undefined)(`legacy participant pages ${version}`, () => {
    const instance = instanceOf(base ?? "http://127.0.0.1");
    const fullRef = { instance, contestId: full.id };
    const minimalRef = { instance, contestId: minimalContestId };

    it.skipIf(select === "no")(
      "serves the parsed catalog when the stand lists contests",
      async () => {
        const feature = await createEjudgeProvider({ transport: transport() }).catalog(instance);
        if (feature === undefined) {
          throw new Error("Missing catalog feature in selection mode");
        }
        await expect(feature.load()).resolves.toEqual(
          expect.arrayContaining([
            expect.objectContaining({ ref: fullRef, title: full.name }),
            expect.objectContaining({ ref: minimalRef, title: minimal.name }),
          ]),
        );
      },
      30_000,
    );

    it.skipIf(select === "yes")(
      "hides the catalog when the stand serves no contest list",
      async () => {
        const feature = await createEjudgeProvider({ transport: transport() }).catalog(instance);
        expect(feature).toBeUndefined();
      },
      30_000,
    );

    it("parses standings with the self row where the contest allows them", async () => {
      const provider = createEjudgeProvider({ transport: transport() });
      const session = await provider.login(fullRef, aliceLogin);
      try {
        expect(full.expected[version].standings).toBe(true);
        const feature = session.standings;
        if (feature === undefined) {
          throw new Error("Missing standings feature");
        }
        const receipt = await session.submit({
          problemId: problemId(problemAId),
          languageId: pythonId,
          source: `${sum}#standings-${crypto.randomUUID()}\n`,
        });
        const isFinal = (run: Awaited<ReturnType<typeof session.run>>) =>
          !["Q", "RUN", "COMPILED", "COMPILING"].includes(run.verdict.kind);
        const readRun = async () => await session.run(receipt.runId);
        await poll(Date.now() + 45_000, readRun, isFinal);
        const standings = await feature.load();
        expect(standings.problems.map((problem) => problem.shortName)).toEqual(
          full.problems.map((problem) => problem.shortName),
        );
        expect(standings.frozen).toBe(false);
        expect(standings.virtual).toBe(false);
        const self = standings.rows.find((row) => row.isCurrentUser);
        expect(self?.displayName).toBe(aliceLogin.login);
        const solvedA = { problemId: problemId(problemAId), verdict: { kind: "OK" } };
        expect(self?.cells).toEqual(expect.arrayContaining([expect.objectContaining(solvedA)]));
      } finally {
        await session.logout();
      }
      const restricted = await provider.login(minimalRef, aliceLogin);
      try {
        expect(minimal.expected[version].standings).toBe(false);
        expect(restricted.standings).toBeUndefined();
        expect(minimal.expected[version].clars).toBe(false);
        expect(restricted.clars).toBeUndefined();
      } finally {
        await restricted.logout();
      }
    }, 90_000);

    it("reuses a standings availability verdict only for the same participant", async () => {
      let standingsCalls = 0;
      const countStandings = () => {
        standingsCalls++;
      };
      const provider = createEjudgeProvider({ transport: transport(countStandings) });
      const first = await provider.login(fullRef, aliceLogin);
      await first.logout();
      const afterFirst = standingsCalls;
      const again = await provider.login(fullRef, aliceLogin);
      try {
        expect(again.standings).toBeDefined();
        expect(standingsCalls).toBe(afterFirst);
      } finally {
        await again.logout();
      }
      const other = await provider.login(fullRef, bobLogin);
      try {
        expect(other.standings).toBeDefined();
        expect(standingsCalls).toBe(afterFirst + 1);
      } finally {
        await other.logout();
      }
    }, 90_000);

    it("lists the full clarification archive and reads an older message", async () => {
      const marker = `clar-probe-${crypto.randomUUID()}`;
      const markers = Array.from(
        { length: 17 },
        (_, index) => `${marker}-${String(index).padStart(2, "0")}`,
      );
      await seedClars(base ?? "http://127.0.0.1", markers);
      const session = await createEjudgeProvider({ transport: transport() }).login(
        fullRef,
        aliceLogin,
      );
      try {
        const feature = session.clars;
        if (feature === undefined) {
          throw new Error("Missing clars feature");
        }
        const { messages } = await feature.list();
        const history = messages.filter((entry) => entry.subject.includes(marker));
        expect(history.map((entry) => entry.subject.split(": ").at(-1))).toEqual(
          markers.toReversed(),
        );
        const mine = history.at(-1);
        expect(mine).toBeDefined();
        const clar = await feature.read(mine?.id ?? "");
        expect(clar.subject).toBe(mine?.subject);
        await expect(feature.read("999999")).rejects.toMatchObject({ kind: "notFound" });
        expect(clar.body).toContain("extra newlines");
        expect(isValidTime(clar)).toBe(true);
        expect(clar.serverTime).toEqual(mine?.serverTime);
        expect(clar.sentAt).toBe(mine?.sentAt);
      } finally {
        await session.logout();
      }
    }, 60_000);
  });
}
