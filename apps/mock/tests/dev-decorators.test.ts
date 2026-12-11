import { describe, expect, it } from "vitest";

import {
  type ContestProvider,
  type ContestSession,
  languageId,
  problemId,
  runId,
  type Transport,
  withAdapters,
} from "@better-judge/contract";

import { createDevAdapters } from "../src/dev-adapter.ts";
import { createDevCaptcha } from "../src/dev-captcha.tsx";
import { createDevRunner } from "../src/dev-runner.ts";
import { createDevTweaksStore } from "../src/dev-tweaks.ts";
import { createFaultTransport } from "../src/fault-transport.ts";

const INSTANCE = { origin: "http://127.0.0.1:8081", entryPath: "/cgi-bin/new-client" } as const;
const TEST_REF = { instance: INSTANCE, contestId: "1" } as const;

const createStubProvider = (): ContestProvider => ({
  kind: "ejudge",
  probe: () => Promise.resolve({ instance: INSTANCE, title: "Stub" }),
  contestInfo: (ref) =>
    Promise.resolve({
      ref,
      title: `Contest ${ref.contestId}`,
    }),
  login: () => Promise.reject(new Error("unused")),
});

const createStubSession = (): ContestSession => ({
  ref: TEST_REF,
  user: { id: "u1", login: "alice", displayName: "Alice" },
  protocolDepth: "testData",
  status: () =>
    Promise.resolve({
      ref: TEST_REF,
      title: "Contest 1",
      phase: "running",
      problems: [{ id: problemId("1"), shortName: "A", name: "Sum" }],
      languages: [{ id: languageId("1"), shortName: "gcc", name: "GCC", family: "c" }],
    }),
  problem: (id) =>
    Promise.resolve({
      id,
      shortName: "A",
      name: "Sum",
      limits: {},
      languages: [languageId("1")],
      viewable: true,
      submittable: true,
      samples: [{ input: "1 2\n", expected: "3\n" }],
    }),
  statement: () => Promise.resolve({ format: "text", body: "Hi" }),
  attachment: () => Promise.reject(new Error("unused")),
  submit: () => Promise.resolve({ runId: runId("1") }),
  runs: () =>
    Promise.resolve([
      {
        id: runId("1"),
        problemId: problemId("1"),
        submittedAt: 1000,
        verdict: { kind: "OK" },
      },
    ]),
  run: (id) =>
    Promise.resolve({
      id,
      problemId: problemId("1"),
      submittedAt: 1000,
      verdict: { kind: "OK" },
      protocolDepth: "testData",
      tests: [{ number: 1, verdict: { kind: "OK" } }],
    }),
  logout: () => Promise.resolve(),
});

const okTransport = (): Transport => ({
  kind: "fetch",
  send: (req) =>
    Promise.resolve({
      status: 200,
      url: req.url,
      headers: new Headers(),
      text: () => Promise.resolve(""),
      bytes: () => Promise.resolve(new Uint8Array()),
    }),
});

describe("createFaultTransport", () => {
  it("injects offline errors and forwards anonymous actions cleanly when online", async () => {
    const store = createDevTweaksStore();
    const transport = createFaultTransport(okTransport(), store);

    const ok = await transport.send({ method: "GET", url: "http://127.0.0.1/ejudge?action=probe" });
    expect(ok.status).toBe(200);

    store.set({ offline: true });
    await expect(
      transport.send({ method: "GET", url: "http://127.0.0.1/ejudge?action=probe" }),
    ).rejects.toMatchObject({ kind: "offline" });
  });

  it("expires session only once per toggle and simulates auth / submit faults", async () => {
    const store = createDevTweaksStore();
    const transport = createFaultTransport(okTransport(), store);

    store.set({ expireSession: true });
    await expect(
      transport.send({
        method: "POST",
        url: "http://127.0.0.1/ejudge",
        body: new URLSearchParams({ action: "main-page" }),
      }),
    ).rejects.toMatchObject({ kind: "sessionExpired" });
    expect(store.getSnapshot().expireSession).toBe(false);

    store.set({ authFault: "rateLimited" });
    await expect(
      transport.send({
        method: "POST",
        url: "http://127.0.0.1/ejudge",
        body: new URLSearchParams({ action: "login-json" }),
      }),
    ).rejects.toMatchObject({ kind: "rateLimited" });
  });
});

describe("createDevCaptcha", () => {
  it("waits for confirmation and resolves a dismissed check separately", async () => {
    const captcha = createDevCaptcha();
    const first = captcha.check();
    expect(captcha.getSnapshot()).toBe(true);
    captcha.complete(false);
    await expect(first).resolves.toBe(false);
    const second = captcha.check();
    captcha.complete(true);
    await expect(second).resolves.toBe(true);
    expect(captcha.getSnapshot()).toBe(false);
  });
});

const runTest = () => Promise.resolve(Uint8Array.of(42));

describe("createDevAdapters", () => {
  it("forgets a logged-out session even when server logout fails", async () => {
    const raw = { ...createStubSession(), logout: () => Promise.reject(new Error("offline")) };
    const provider = {
      ...createStubProvider(),
      transport: okTransport(),
      login: () => Promise.resolve(raw),
    };
    const { adapters, registry } = createDevAdapters(provider, createDevTweaksStore());
    const session = await withAdapters(provider, adapters).login(TEST_REF, {
      login: "alice",
      password: "pass",
    });

    expect(registry.activeRawSessions()).toEqual([raw]);
    await expect(registry.decorate(raw).logout()).rejects.toThrow("offline");
    expect(registry.activeRawSessions()).toEqual([]);
    await expect(session.logout()).rejects.toThrow("offline");
  });

  it("keeps features discovered after login and respects a reduced protocol depth", async () => {
    const store = createDevTweaksStore();
    const { registry } = createDevAdapters(createStubProvider(), store);
    const base = createStubSession();
    const customRun = {
      supports: (id: string) => id === "1",
      submit: () => Promise.resolve("1"),
      result: () => Promise.reject(new Error("unused")),
    };
    let isDiscovered = false;
    const raw = {
      ...base,
      status: () => {
        isDiscovered = true;
        return base.status();
      },
    };
    Object.defineProperties(raw, {
      customRun: { get: () => (isDiscovered ? customRun : undefined) },
      protocolDepth: { get: () => (isDiscovered ? "testData" : "verdict") },
      runTest: { get: () => (isDiscovered ? runTest : undefined) },
    });
    const session = registry.register(raw);
    expect(session.customRun).toBeUndefined();
    expect(session.runTest).toBeUndefined();
    await session.status();
    expect(session.customRun?.supports?.(problemId("1"))).toBe(true);
    expect(session.protocolDepth).toBe("testData");
    expect(session.runTest).toBe(runTest);
    store.set({ protocolDepthOverride: "tests" });
    expect(registry.decorate(raw).runTest).toBeUndefined();
  });

  it("toggles standings, deadlines, variant, protocol depth, and rare verdicts", async () => {
    const store = createDevTweaksStore();
    const { registry } = createDevAdapters(createStubProvider(), store);
    const raw = createStubSession();

    expect(registry.decorate(raw).standings).toBeUndefined();
    store.setFeatures({ demoStandings: true });
    const fullSession = registry.decorate(raw);
    expect(await fullSession.standings?.load()).toMatchObject({
      rows: [
        { place: "1", isCurrentUser: false },
        { place: "2", isCurrentUser: false },
      ],
    });
    expect(fullSession.deadlines).toBeDefined();
    expect(fullSession.variant).toBeUndefined();
    const fullRun = await fullSession.run(runId("1"));
    expect(fullRun.protocolDepth).toBe("testData");
    expect(fullRun.verdict.kind).toBe("OK");

    store.setFeatures({ demoStandings: false, deadlines: "off", variant: true });
    store.set({ protocolDepthOverride: "verdict", verdictOverride: "PR" });

    const strippedSession = registry.decorate(raw);
    expect(strippedSession.standings).toBeUndefined();
    expect(strippedSession.deadlines).toBeUndefined();
    expect(strippedSession.variant).toBeDefined();
    const overriddenRun = await strippedSession.run(runId("1"));
    expect(overriddenRun.protocolDepth).toBe("verdict");
    expect(overriddenRun.verdict.kind).toBe("PR");
  });
});

describe("createDevRunner", () => {
  it("runs CE, TL, RT, and auto modes and echoes manual > published compile options", async () => {
    const store = createDevTweaksStore();
    const runner = createDevRunner(store);
    const controller = new AbortController();

    const baseJob = {
      source: "print(sum(map(int, input().split())))\n",
      language: {
        id: languageId("1"),
        shortName: "python3",
        name: "Python 3",
        family: "python" as const,
      },
      limits: { timeMs: 1000, memoryBytes: 64 * 1024 * 1024 },
      tests: [{ id: "1", input: "1 2\n", expected: "3\n" }],
      compileOptions: { manual: "-O3", published: "-O2" },
    };

    const autoReport = await runner.run(baseJob, controller.signal);
    expect(autoReport).toMatchObject({
      kind: "executed",
      compileOptions: { source: "manual" },
      tests: [{ verdict: "OK" }],
    });

    store.set({ localRunMode: "ce" });
    const ceReport = await runner.run(baseJob, controller.signal);
    expect(ceReport.kind).toBe("compileError");

    store.set({ localRunMode: "tl" });
    const tlReport = await runner.run(baseJob, controller.signal);
    expect(tlReport).toMatchObject({ kind: "executed", tests: [{ verdict: "TL" }] });

    store.set({ localRunMode: "rt" });
    const rtReport = await runner.run(baseJob, controller.signal);
    expect(rtReport).toMatchObject({ kind: "executed", tests: [{ verdict: "RT" }] });
  });
});
