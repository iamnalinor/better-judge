import { describe, expect, it } from "vitest";

import {
  capabilitiesOf,
  isProviderError,
  languageId,
  problemId,
  runId,
} from "@better-judge/contract";
import { createMockProvider, createTweaksStore, type MockClock } from "@better-judge/provider-mock";

const NOW = Date.UTC(2026, 11, 1, 9);
const ref = {
  contestId: "2401",
  instance: { origin: "https://mock.invalid", entryPath: "/" },
};
const credentials = { login: "petrov", password: "example" };
const input = { problemId: problemId("13"), languageId: languageId("c"), source: "solution" };

const setup = (initial?: Parameters<typeof createTweaksStore>[0]) => {
  const timers = new Set<() => void>();
  const flush = () => {
    const scheduled = [...timers];
    timers.clear();
    for (const timer of scheduled) {
      timer();
    }
  };
  let now = NOW;
  const clock: MockClock = {
    now: () => now,
    schedule: (task) => {
      timers.add(task);
      return () => {
        timers.delete(task);
      };
    },
  };
  const tweaks = createTweaksStore(initial);
  const provider = createMockProvider({ tweaks, clock });
  return {
    provider,
    tweaks,
    timers,
    flush,
    advance: (ms: number) => {
      now += ms;
    },
    login: async () => await provider.login(ref, credentials),
  };
};

describe("mock provider", () => {
  it("opens a session with the prototype catalog and conditions, then closes it", async () => {
    const { provider, login } = setup();
    const catalog = await provider.catalog?.(ref.instance);
    expect(await catalog?.load()).toContainEqual(await provider.contestInfo(ref));
    const session = await login();
    expect(session.user).toMatchObject({ login: "petrov", displayName: "Петров И.А." });
    expect(
      (await session.status()).languages.map((language) => language.toolchain?.family),
    ).toEqual(["c", "cpp", "python"]);
    const statement = await session.statement(input.problemId);
    expect(statement.body).toContain('class="katex-display"');
    expect(statement.samples).toEqual([
      { input: "17 5", expected: "3 2" },
      { input: "-17 5", expected: "-4 3" },
    ]);
    await session.logout();
    await expect(session.status()).rejects.toMatchObject({ kind: "sessionExpired" });
  });

  it("advances only when run is polled and remembers the script across logins", async () => {
    const { login, tweaks } = setup({
      history: "none",
      verdictScript: { verdict: { kind: "TL" }, polls: 3 },
    });
    const first = await login();
    const { runId: id } = await first.submit(input);
    tweaks.update({ verdictScript: { verdict: { kind: "OK" }, polls: 2 } });
    expect(await first.runs({})).toMatchObject([{ id, verdict: { kind: "Q" } }]);
    expect(await first.run(id)).toMatchObject({ verdict: { kind: "RUN" } });
    await first.logout();
    const second = await login();
    expect(await second.run(id)).toMatchObject({ verdict: { kind: "RUN" } });
    const finished = await second.run(id);
    expect(finished).toMatchObject({ verdict: { kind: "TL" }, timeMs: 1000 });
    expect(finished.memoryBytes).toBeGreaterThan(0);
  });

  it("returns an explicit partial verdict in the count scoring scenario", async () => {
    const { login } = setup({
      history: "none",
      verdictScript: { verdict: { kind: "PT" }, polls: 2 },
    });
    const session = await login();
    const { runId: id } = await session.submit(input);
    expect(await session.run(id)).toMatchObject({ verdict: { kind: "RUN" } });
    expect(await session.run(id)).toMatchObject({ verdict: { kind: "PT" }, passedTests: 7 });
  });

  it("reports a network outage and recovers when the connection returns", async () => {
    const { login, tweaks } = setup();
    const session = await login();
    tweaks.update({ offline: true });
    await expect(session.status()).rejects.toSatisfy(isProviderError);
    await expect(session.status()).rejects.toMatchObject({ kind: "offline", retryable: true });
    tweaks.update({ offline: false });
    expect(await session.status()).toMatchObject({ phase: "running" });
  });

  it("records the submission when the acknowledgement is lost", async () => {
    const { login } = setup({ history: "none", submitOutcomeUnknown: true });
    const session = await login();
    await expect(session.submit(input)).rejects.toMatchObject({
      kind: "submitOutcomeUnknown",
      retryable: false,
    });
    expect(await session.runs({ problemId: input.problemId })).toMatchObject([
      { verdict: { kind: "Q" } },
    ]);
  });

  it("consumes the expiration once across concurrent requests", async () => {
    const { login, tweaks } = setup({ sessionExpired: true });
    const session = await login();
    const requests = await Promise.allSettled([session.status(), session.status()]);
    expect(requests).toMatchObject([
      { status: "rejected", reason: { kind: "sessionExpired" } },
      { status: "fulfilled" },
    ]);
    expect(tweaks.get().sessionExpired).toBe(false);
  });

  it("updates capabilities and optional properties on the same session", async () => {
    const { provider, login, tweaks } = setup();
    const observed: boolean[] = [];
    const unsubscribe = tweaks.subscribe(() => {
      observed.push(capabilitiesOf(session).standings);
    });
    const session = await login();
    tweaks.update({
      features: {
        catalog: false,
        standings: false,
        deadlines: false,
        variant: false,
        customRun: false,
        clars: false,
      },
      protocolDepth: "verdict",
    });
    expect(await provider.catalog?.(ref.instance)).toBeUndefined();
    expect(capabilitiesOf(session)).toEqual({
      standings: false,
      deadlines: false,
      variantFilter: false,
      customRun: false,
      clars: false,
      protocolDepth: "verdict",
      runTest: false,
    });
    expect("standings" in session).toBe(false);
    tweaks.update({ features: { standings: true }, protocolDepth: "tests" });
    unsubscribe();
    expect(observed).toEqual([false, true]);
    expect(capabilitiesOf(session)).toMatchObject({ standings: true, protocolDepth: "tests" });
  });

  it("cancels latency, discards the timer and preserves an armed expiration", async () => {
    const { login, tweaks, timers, flush } = setup();
    const session = await login();
    tweaks.update({ latencyMs: 500, sessionExpired: true });
    const controller = new AbortController();
    const pending = session.status(controller.signal);
    expect(timers.size).toBe(1);
    controller.abort(new Error("caller reason"));
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(timers.size).toBe(0);
    expect(tweaks.get().sessionExpired).toBe(true);
    await expect(session.status(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(timers.size).toBe(0);
    const next = session.status();
    expect(timers.size).toBe(1);
    flush();
    await expect(next).rejects.toMatchObject({ kind: "sessionExpired" });
    expect(timers.size).toBe(0);
  });

  it("reports soft, past and blocking deadlines and closes submissions as the clock advances", async () => {
    const { login, advance } = setup({ deadline: "hour" });
    const session = await login();
    const notes = await session.deadlines?.load();
    expect(notes).toHaveLength(3);
    expect(notes?.find((note) => note.blocksSubmission === true)).toMatchObject({
      title: "Дедлайн",
      at: NOW + 2_832_000,
    });
    const soft = notes?.find(({ title }) => title === "Мягкий дедлайн");
    expect(soft?.problemId).toBe(input.problemId);
    expect(soft?.note).toBeTruthy();
    expect(notes?.some(({ at }) => at === NOW - 86_400_000)).toBe(true);
    expect((await session.problem(input.problemId)).submittable).toBe(true);
    advance(2_832_000);
    expect(await session.problem(input.problemId)).toMatchObject({ submittable: false });
    await expect(session.submit(input)).rejects.toMatchObject({ kind: "contestNotRunning" });
  });

  it("supplies test details and byte ranges at the configured protocol depth", async () => {
    const { login, tweaks } = setup({ protocolDepth: "testData", testData: "selective" });
    const session = await login();
    const verdict = await session.run(runId("47"));
    expect(verdict).toMatchObject({ protocolDepth: "testData", failedTest: 6 });
    expect(await session.runTest?.(runId("47"), 1, "input", { offset: 1, length: 2 })).toEqual(
      new TextEncoder().encode("7 "),
    );
    await expect(session.runTest?.(runId("47"), 6, "input")).rejects.toMatchObject({
      kind: "notFound",
    });
    tweaks.update({ scoring: "points" });
    expect(await session.run(runId("48"))).toMatchObject({ verdict: { kind: "PT" }, score: 65 });
    expect(await session.runTest?.(runId("48"), 5, "output")).toEqual(
      new TextEncoder().encode("4"),
    );
    await expect(session.runTest?.(runId("48"), 9, "input")).rejects.toMatchObject({
      kind: "notFound",
    });
    tweaks.update({ checker: false, testData: "full" });
    await expect(session.runTest?.(runId("47"), 6, "checker")).rejects.toMatchObject({
      kind: "notFound",
    });
    expect(await session.runTest?.(runId("47"), 6, "input")).toEqual(
      new TextEncoder().encode("-1000000000 7"),
    );
  });

  it("uses the current numbering, scores and seeded history in the standings", async () => {
    const { login, tweaks } = setup({ numbering: "letters", scoring: "points", penalty: true });
    const session = await login();
    expect(await session.problem(input.problemId)).toMatchObject({ shortName: "M", attempts: 3 });
    const results = await session.standings?.load();
    expect(results?.problems).toHaveLength(22);
    expect(results?.rows).toHaveLength(161);
    expect(results?.rows.find(({ isCurrentUser }) => isCurrentUser)).toMatchObject({
      score: 165,
      solved: 2,
      penalty: 98,
    });
    tweaks.update({ history: "none" });
    expect(await session.runs({})).toEqual([]);
    const reset = await session.standings?.load();
    expect(reset?.rows.find(({ isCurrentUser }) => isCurrentUser)).toMatchObject({
      score: 0,
      solved: 0,
    });
  });

  it("restores fixtures when the stand resets with no active sessions", async () => {
    const { login, tweaks } = setup();
    const first = await login();
    const submitted = await first.submit(input);
    await first.logout();
    tweaks.reset();
    const second = await login();
    expect(await second.runs({})).toHaveLength(48);
    await expect(second.run(submitted.runId)).rejects.toMatchObject({ kind: "notFound" });
  });

  it("offers a variant, clarification and a separate custom run", async () => {
    const { login } = setup({ history: "none", verdictScript: { verdict: { kind: "OK" } } });
    const session = await login();
    expect(await session.variant?.load()).toContain(input.problemId);
    const clars = await session.clars?.list();
    const first = clars?.[0];
    expect(first?.id).toBe("1");
    expect(await session.clars?.read("1")).toMatchObject({ subject: first?.subject });
    const id = await session.customRun?.submit({ ...input, stdin: "-17 5" });
    expect(id).toBe("1");
    expect(await session.customRun?.result("1")).toMatchObject({
      verdict: { kind: "OK" },
      stdout: "-4 3",
    });
    expect(await session.runs({})).toEqual([]);
  });

  it.each([
    ["wrong", "invalidCredentials"],
    ["captcha", "forbidden"],
    ["net", "timeout"],
  ] as const)("maps the %s login outcome to %s", async (loginOutcome, kind) => {
    const { login } = setup({ loginOutcome });
    await expect(login()).rejects.toMatchObject({ kind });
  });
});
