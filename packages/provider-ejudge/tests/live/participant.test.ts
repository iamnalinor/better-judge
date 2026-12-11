import { JSDOM } from "jsdom";
import { readFile } from "node:fs/promises";
import { env } from "node:process";
import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  capabilitiesOf,
  type ContestSession,
  isProviderError,
  languageId,
  problemId,
  type RunDetails,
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
const select = (env["EJ_CONTEST_SELECT"] ?? "no") === "yes" ? "yes" : "no";
const [full, minimal, closed] = manifest.contests;
const alice = manifest.users.find((u) => u.login === "bj-alice");
const observer = manifest.users.find((u) => u.login === "bj-observer");
const gcc = manifest.languages.find((l) => l.shortName === "gcc");
const python = manifest.languages.find((l) => l.shortName === "python3");
if (
  full === undefined ||
  minimal === undefined ||
  closed === undefined ||
  alice === undefined ||
  observer === undefined ||
  gcc === undefined ||
  python === undefined
) {
  throw new Error("Missing participant seed");
}
const a = full.problems.find((p) => p.shortName === "A");
const d = full.problems.find((p) => p.attachment !== undefined);
if (a === undefined || d?.attachment === undefined) {
  throw new Error("Missing sample or attachment problem");
}
const attachment = d.attachment;
const problem = problemId(a.id);
const language = languageId(python.id);
const sum = "print(sum(map(int,input().split())))\n";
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

function transport(): Transport {
  return {
    kind: "fetch",
    send: async (req, signal) => {
      const res = await fetch(
        new Request(req.url, {
          method: req.method,
          ...(req.body !== undefined && { body: req.body }),
          ...(req.headers !== undefined && { headers: req.headers }),
          signal: signal ?? AbortSignal.timeout(10_000),
          redirect: "manual",
          credentials: "omit",
        }),
      );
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

async function finished<T extends { verdict: { kind: string } }>(read: () => Promise<T>) {
  const deadline = Date.now() + 45_000;
  do {
    const result = await read();
    if (!["Q", "RUN", "COMPILED", "COMPILING"].includes(result.verdict.kind)) {
      return result;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  } while (Date.now() < deadline);
  throw new Error("Judge did not finish in 45 seconds");
}

async function judge(
  session: ContestSession,
  source: string,
  lang = language,
): Promise<RunDetails> {
  const marker = lang === language ? "#" : "//";
  const uniqueSource = `${source + marker + crypto.randomUUID()}\n`;
  const receipt = await session.submit({
    problemId: problem,
    languageId: lang,
    source: uniqueSource,
  });
  return await finished(async () => await session.run(receipt.runId));
}
for (const { version, base } of targets) {
  describe.skipIf(base === undefined)(`participant API ${version}`, () => {
    const instance = instanceOf(base ?? "http://127.0.0.1");
    const provider = createEjudgeProvider({ transport: transport() });
    const ref = { instance, contestId: full.id };
    const expected = full.expected[version];
    it("probes, authenticates, reads statements, and downloads the seeded PNG", async () => {
      // The stand is recreated per selection mode; the probe reflects the served page.
      expect((await provider.probe(instance)).contestList).toBe(select);
      expect((await provider.contestInfo(ref)).title).toBe(full.name);
      const session = await provider.login(ref, alice);
      try {
        expect(session.user.id).toBe(alice.id);
        const status = await session.status();
        expect(status.phase).toBe("running");
        expect(status.problems).toHaveLength(full.problems.length);
        expect((await session.problem(problem)).limits).toEqual(a.limits);
        const statement = await session.statement(problem);
        expect(statement.samples).toHaveLength(a.exampleCount ?? 0);
        expect(statement.samples?.[0]).toEqual({ input: "2 3", expected: "5" });
        const diagram = await session.statement(problemId(d.id));
        expect(diagram.format).toBe("html");
        expect(diagram.body).toContain(attachment.name);
        const file = await session.attachment(problemId(d.id), attachment.name);
        expect(file.type).toBe(attachment.contentType);
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- Fixed seed path, independent of the test runner's cwd.
        const png = await readFile(
          new URL(
            "../../../../docker/ejudge/seed/problems/D/attachments/diagram.png",
            import.meta.url,
          ),
        );
        expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array(png));
        await expect(session.attachment(problemId(d.id), "missing.png")).rejects.toThrow(
          "protocol (ERR_OPERATION_FAILED)",
        );
        expect(session.customRun?.supports?.(problem)).toBe(true);
        expect(session.deadlines !== undefined).toBe(expected.deadlines);
        const notes = await session.deadlines?.load();
        expect(notes?.some((note) => note.title === "Мягкий дедлайн") ?? false).toBe(
          expected.deadlines,
        );
      } finally {
        await session.logout();
      }
      await expect(session.status()).rejects.toMatchObject({ kind: "sessionExpired" });
    }, 30_000);
    it("judges correct, wrong, invalid and time-limited solutions and reads visible test bytes", async () => {
      await provider.probe(instance);
      const session = await provider.login(ref, alice);
      try {
        const ok = await judge(session, sum);
        expect(await session.runMessages(ok.id)).toEqual([]);
        expect(ok.verdict.kind).toBe("OK");
        expect(ok.protocolDepth).toBe(expected.protocolDepth);
        expect(provider.profile(instance)).toMatchObject({
          contestList: select,
          inlineTests: version === "v3.10.3" ? "no" : "yes",
          softDeadlines: expected.deadlines ? "yes" : "unknown",
          markdownStatements: "unknown",
          contentType: version === "v3.10.3" ? "no" : "yes",
        });
        expect(session.protocolDepth).toBe(expected.protocolDepth);
        expect(await session.runs({ problemId: problem })).toContainEqual(
          expect.objectContaining({ id: ok.id }),
        );
        const range = { offset: 2, length: 1 };
        const bytes = await session.runTest?.(ok.id, 1, "input", range);
        // The first seeded input in problems/A/cases.tsv is "2 3". A nonzero
        // offset distinguishes the requested byte from the start of the file.
        expect(bytes).toEqual(new TextEncoder().encode("3"));
        const wrong = await judge(session, "print(123456)\n");
        expect(wrong.verdict.kind).toBe("WA");
        expect((await session.problem(problem)).solved).toBe(true);
        expect(
          wrong.protocolDepth !== "verdict" && wrong.tests.some((t) => t.verdict.kind === "WA"),
        ).toBe(true);
        const ce = await judge(
          session,
          "#error intentional compilation error\n",
          languageId(gcc.id),
        );
        expect(ce.verdict.kind).toBe("CE");
        expect(ce.protocolDepth).toBe("verdict");
        expect(ce.compilerLog).toContain("intentional compilation error");
        const slow = await judge(session, "while True:\n    pass\n");
        expect(slow.verdict.kind).toBe("TL");
        expect(
          slow.protocolDepth !== "verdict" && slow.tests.some((t) => t.verdict.kind === "TL"),
        ).toBe(true);
        expect(session.customRun !== undefined).toBe(expected.customRun);
        if (session.customRun === undefined) {
          throw new Error("Missing custom run feature");
        }
        const custom = session.customRun;
        const id = await custom.submit({
          problemId: problem,
          languageId: language,
          source: sum,
          stdin: "17 25\n",
        });
        expect((await finished(async () => await custom.result(id))).stdout?.trim()).toBe("42");
      } finally {
        await session.logout();
      }
    }, 300_000);
    it("respects the minimal and scheduled contest permissions", async () => {
      const session = await provider.login({ instance, contestId: minimal.id }, alice);
      try {
        expect(session.customRun !== undefined).toBe(minimal.expected[version].customRun);
        expect((await judge(session, sum)).protocolDepth).toBe(
          minimal.expected[version].protocolDepth,
        );
        expect(session.runTest).toBeUndefined();
      } finally {
        await session.logout();
      }
      const future = await provider.login({ instance, contestId: closed.id }, observer);
      try {
        await expect(future.problem(problem)).rejects.toMatchObject({ kind: "contestNotRunning" });
      } finally {
        await future.logout();
      }
    }, 60_000);
    it("reads the participant info compiler table through the normal session", async () => {
      const session = await provider.login(ref, alice);
      const feature = session.compilerOptions;
      if (feature === undefined) {
        throw new Error("Missing compiler options feature");
      }
      try {
        expect(capabilitiesOf(session).compilerOptions).toBe(true);
        expect(await feature.load()).toEqual(
          expect.arrayContaining([
            { languageId: languageId(gcc.id), text: "-Wall -O2 -lm" },
            { languageId: language, text: "" },
          ]),
        );
      } finally {
        await session.logout();
      }
      await expect(feature.load()).rejects.toMatchObject({ kind: "sessionExpired" });
    }, 30_000);
    it("clears local credentials when the logout acknowledgement is lost", async () => {
      const http = transport();
      const logger = { debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
      const secrets = new Set([alice.password]);
      let count = 0;
      const wrapped: Transport = {
        ...http,
        send: async (req, signal) => {
          count++;
          const res = await http.send(req, signal);
          if (req.body instanceof URLSearchParams && req.body.get("action") === "logout") {
            for (const key of ["SID", "EJSID"]) {
              for (const value of req.body.getAll(key)) {
                secrets.add(value);
              }
            }
            await res.text();
            throw new TypeError([...secrets].join("/"));
          }
          return res;
        },
      };
      const session = await createEjudgeProvider({ transport: wrapped, logger }).login(ref, alice);
      let failure: unknown;
      try {
        await session.logout();
      } catch (error) {
        failure = error;
      }
      if (!isProviderError(failure)) {
        throw new Error("Missing network failure");
      }
      expect(failure.kind).toBe("offline");
      const calls = count;
      await expect(session.status()).rejects.toMatchObject({ kind: "sessionExpired" });
      expect(count).toBe(calls);
      expect(secrets.size).toBe(3);
      const serialized = [
        JSON.stringify(session),
        // eslint-disable-next-line @typescript-eslint/no-base-to-string -- Exercise the same coercion consumers use in diagnostic strings.
        String(session),
        failure.stack,
        failure.message,
        JSON.stringify(failure),
        ...Object.values(logger).map((log) => JSON.stringify(log.mock.calls)),
      ].join(" ");
      expect([...secrets].some((secret) => serialized.includes(secret))).toBe(false);
    }, 20_000);
    it("distinguishes login rejection from a session invalidated on the server", async () => {
      await expect(provider.login(ref, { ...alice, password: "incorrect" })).rejects.toMatchObject({
        kind: "invalidCredentials",
      });
      const http = transport();
      let shouldInvalidate = false;
      const instrumented: Transport = {
        ...http,
        send: async (req, signal) => {
          if (shouldInvalidate && req.body instanceof URLSearchParams) {
            shouldInvalidate = false;
            const body = new URLSearchParams(req.body);
            body.set("action", "logout");
            await http.send({ ...req, body }, signal);
          }
          return await http.send(req, signal);
        },
      };
      const session = await createEjudgeProvider({ transport: instrumented }).login(ref, alice);
      shouldInvalidate = true;
      await expect(session.attachment(problemId(d.id), attachment.name)).rejects.toMatchObject({
        kind: "sessionExpired",
      });
      await expect(session.status()).rejects.toMatchObject({ kind: "sessionExpired" });
    }, 20_000);
  });
}
