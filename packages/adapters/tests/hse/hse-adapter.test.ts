import { describe, expect, test, vi } from "vitest";

// @vitest-environment jsdom
import {
  type AdapterContext,
  type ContestSession,
  type ContestStatus,
  isProviderError,
  problemId,
  type ProblemSummary,
  providerError,
  runId,
} from "@better-judge/contract";

import type { DescribeError } from "../../src/hse/page-diagnostic.ts";

import { hseDeadlineHeaderLabel } from "../../src/hse/deadline-label.ts";
import { createHseAdapter } from "../../src/hse/hse-adapter.ts";
import { fixtureHtml } from "../support/fixture-html.ts";

const instance = { origin: "http://localhost:8080", entryPath: "/cgi-bin/new-client" };
const user = { id: "synthetic", login: "hse26101991", displayName: "Тестов Альфа Бета" };
const ref = { instance, contestId: "840" };
const nativeDeadline = { at: 1_798_000_000_000, title: "Тестовый срок", blocksSubmission: true };
const problems = [
  { id: problemId("1"), shortName: "7" },
  { id: problemId("2"), shortName: "8" },
  { id: problemId("3"), shortName: "11" },
];
const stream = '<a href="/cgi-bin/new-client?contest_id=831">Поток</a>';
const labels = (status: ContestStatus) => status.problems.map(({ shortName }) => shortName);

async function rejectionOf(operation: Promise<unknown> | undefined): Promise<unknown> {
  try {
    await operation;
  } catch (error) {
    return error;
  }
  throw new Error("Expected the HSE request to fail");
}

function scheduleRow(label: string, problems: readonly (readonly [string, string?])[]) {
  const cells = problems.map(([number, icon]) => {
    const marker = icon === undefined ? "" : `<abbr><img src="/img/${icon}.svg"></abbr>`;
    return `<td>${number}</td><td class="dot">${marker}</td>`;
  });
  return `<tr><td class="student">${label}</td>${cells.join("")}</tr>`;
}

function groupPage(rows: string, contestId = "840") {
  return `
    <a href="#hw1">ДЗ</a>
    <div class="tabcontent" id="block_hw1">
      <div class="main">
        <h1>Группа</h1>
        <a href="/cgi-bin/new-client?contest_id=${contestId}">Открыть</a>
        <h2>Крайний срок загрузки в систему</h2><p>12 декабря 2026 10:00 MSK</p>
      </div>
      <div class="schedule"><table>${rows}</table></div>
    </div>`;
}

function group(label: string, codes = ["7", "11"], contestId?: string) {
  return groupPage(
    scheduleRow(
      label,
      codes.map((code) => [code]),
    ),
    contestId,
  );
}

const match = group("Тестов А. Б.");
const other = group("Примеров Х. Я.");
const allIds = ["1", "2", "3"];

const publicPages: Readonly<Record<string, string>> = {
  "/hse/": stream,
  "/hse/261/": match,
  "/hse/2610/": other,
};

type PageResponse = Error | string | { readonly bodyError: Error } | { readonly status: number };

function setup(
  pages: Readonly<Record<string, PageResponse>> = {},
  contestProblems: readonly ProblemSummary[] = problems,
  describeError?: DescribeError,
) {
  const logger = { warn: vi.fn() };
  const send = vi.fn<AdapterContext["transport"]["send"]>(async (request) => {
    await Promise.resolve();
    const path = new URL(request.url).pathname;
    const value = pages[path];
    if (value instanceof Error) {
      throw value;
    }
    const html = typeof value === "string" ? value : (publicPages[path] ?? "");
    const text = vi.fn<() => Promise<string>>().mockResolvedValue(html);
    if (typeof value === "object" && "bodyError" in value) {
      text.mockRejectedValue(value.bodyError);
    }
    return {
      status: typeof value === "object" && "status" in value ? value.status : 200,
      url: request.url,
      headers: new Headers(),
      text,
      bytes: vi.fn(),
    };
  });

  const context: AdapterContext = { transport: { kind: "fetch", send }, instance, user };
  const adapter = createHseAdapter({
    logger,
    testOrigin: instance.origin,
    ...(describeError !== undefined && { describeError }),
  });
  const session = {
    ref,
    user,
    protocolDepth: "verdict",
    status: vi.fn<ContestSession["status"]>().mockResolvedValue({
      ref,
      title: "Тестовый контест",
      languages: [],
      problems: contestProblems,
    }),
    problem: vi.fn(),
    statement: vi.fn(),
    attachment: vi.fn(),
    submit: vi.fn(),
    runs: vi.fn(),
    run: vi.fn(),
    logout: vi.fn(),
    deadlines: {
      load: vi
        .fn<NonNullable<ContestSession["deadlines"]>["load"]>()
        .mockResolvedValue([nativeDeadline]),
    },
  } satisfies ContestSession;
  const requestPaths = () =>
    send.mock.calls
      .map(([request]) => new URL(request.url).pathname)
      .toSorted((left, right) => left.localeCompare(right));
  return { adapter, context, logger, requestPaths, session };
}

describe("HSE adapter", () => {
  test("accepts the real origin and only an explicitly configured test origin", () => {
    expect(createHseAdapter().matches(instance)).toBe(false);
    expect(createHseAdapter().matches({ ...instance, origin: "https://contest.solutions" })).toBe(
      true,
    );
    expect(
      createHseAdapter().matches({ ...instance, origin: "https://contest.solutions.example" }),
    ).toBe(false);
    expect(setup().adapter.matches(instance)).toBe(true);
  });

  test("uses the anonymous stream and a single group lookup shared by the session features", async () => {
    const { adapter, context, session, requestPaths } = setup();
    const streamCatalog = adapter.catalog({ instance, transport: context.transport });
    await expect(streamCatalog.load()).resolves.toEqual([
      { ref: { instance, contestId: "831" }, title: "Поток" },
    ]);
    expect(requestPaths()).toEqual(["/hse/"]);

    const decorated = adapter.decorate(session, context);
    const [variant, deadlines] = await Promise.all([
      decorated.variant?.load(new AbortController().signal),
      decorated.deadlines?.load(new AbortController().signal),
    ]);

    expect(variant).toEqual(["1", "3"]);
    expect(deadlines).toEqual([
      {
        at: nativeDeadline.at,
        formatHeaderLabel: expect.any(Function) as (nowMs: number) => string | undefined,
        title: "Дедлайн",
      },
    ]);
    expect((await decorated.status()).problems).toEqual(problems);
    expect(decorated.logout).toBe(session.logout);
    await expect(decorated.variant?.load()).resolves.toEqual(["1", "3"]);
    expect(requestPaths()).toEqual(["/hse/", "/hse/261/", "/hse/2610/"]);
  });

  test("matches variant numbers to contest-prefixed eJudge task names", async () => {
    const contestProblems = problems.map((problem) => ({
      ...problem,
      shortName: `02-${problem.shortName}`,
    }));
    const { adapter, context, session } = setup({}, contestProblems);

    await expect(adapter.decorate(session, context).variant?.load()).resolves.toEqual(["1", "3"]);
  });

  test("uses HSE titles and numeric labels without changing judge IDs or sample output", async () => {
    const { adapter, context, session, requestPaths } = setup(
      {
        "/hse/": '<a href="/cgi-bin/new-client?contest_id=840">Массивы</a>',
      },
      [{ id: problemId("33"), shortName: "02-10", title: "Задача" }],
    );
    const output = "<h4>Output</h4><pre>2\n</pre>";
    const statement = `<h3>Problem 02-10: Задача</h3>${output}`;
    session.statement.mockResolvedValue({
      format: "html",
      body: fixtureHtml(statement),
    });
    const view = adapter.decorate(session, context);
    expect(await view.status()).toMatchObject({
      title: "Тестовый контест",
      problems: [{ id: "33", shortName: "10" }],
    });
    expect((await view.statement(problemId("33"))).body).toBe(statement);
    session.statement.mockResolvedValue({
      format: "html",
      body: fixtureHtml("<h3>Важное условие</h3>"),
    });
    expect((await view.statement(problemId("33"))).body).toBe("<h3>Важное условие</h3>");
    await view.status();
    expect(requestPaths()).toEqual([]);
    await expect(adapter.loadTitle(ref, context.transport)).resolves.toBe("Массивы");
    expect(requestPaths()).toEqual(["/hse/"]);
  });

  test("labels every read of a lazily opened contest, including summary reads", async () => {
    const { adapter, context, session } = setup({}, [
      { id: problemId("1"), shortName: "02-7" },
      { id: problemId("2"), shortName: "03-8" },
    ]);
    const view = adapter.decorate(session, context);

    expect(labels(await view.status())).toEqual(["7", "8"]);
    expect(labels(await view.status({ summary: { retry: async (read) => await read() } }))).toEqual(
      ["7", "8"],
    );
  });

  test("shares one group lookup between contest sessions of the same student", async () => {
    const { adapter, session, context, requestPaths } = setup();
    const first = adapter.decorate(session, context);
    const second = adapter.decorate({ ...session, ref: { instance, contestId: "841" } }, context);
    await Promise.all([first.variant?.load(), second.deadlines?.load()]);
    expect(requestPaths()).toEqual(["/hse/261/", "/hse/2610/"]);
  });

  test("shows ready homework for a confirmed student even if another tab is incomplete", async () => {
    const incompleteGroup = `${match}<a href="#hw2">Новое ДЗ</a>
      <div id="block_hw2"><div class="main"><h1>Новое ДЗ</h1></div></div>`;
    const { adapter, context, session } = setup({ "/hse/261/": incompleteGroup });
    const decorated = adapter.decorate(session, {
      ...context,
      user: { ...user, login: "hse2611" },
    });

    await expect(decorated.variant?.load()).resolves.toEqual(["1", "3"]);
    await expect(adapter.decorate(session, context).variant?.load()).resolves.toEqual(allIds);
  });

  test("keeps all problems when two short names match the same assignment number", async () => {
    const { adapter, context, session } = setup({}, [
      { id: problemId("1"), shortName: "02-7" },
      { id: problemId("2"), shortName: "03-7" },
      { id: problemId("3"), shortName: "02-11" },
    ]);

    await expect(adapter.decorate(session, context).variant?.load()).resolves.toEqual(allIds);
  });

  test("ignores HTTP 404 on a non-existent speculative candidate group", async () => {
    const { adapter, context, session, logger } = setup({
      "/hse/2611/": { status: 404 },
    });
    const decorated = adapter.decorate(session, {
      ...context,
      user: { ...user, login: "hse26111991" },
    });

    await expect(decorated.variant?.load()).resolves.toEqual(["1", "3"]);
    await expect(decorated.deadlines?.load()).resolves.toEqual([
      {
        at: nativeDeadline.at,
        formatHeaderLabel: expect.any(Function) as (nowMs: number) => string | undefined,
        title: "Дедлайн",
      },
    ]);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  test.each([
    { name: "no name match", pages: { "/hse/261/": other } },
    { name: "a match in both groups", pages: { "/hse/2610/": match } },
    {
      name: "a failed request to the other candidate",
      retries: true,
      pages: { "/hse/2610/": new Error(user.login) },
    },
    { name: "a non-success status", retries: true, pages: { "/hse/2610/": { status: 500 } } },
    {
      name: "a failed response body",
      retries: true,
      pages: { "/hse/2610/": { bodyError: new Error(user.login) } },
    },
    {
      name: "an invalid response from the other candidate",
      retries: true,
      pages: { "/hse/2610/": "<h1>Unavailable</h1>" },
    },
  ])("shows all judge problems for $name", async ({ pages, retries = false }) => {
    const { adapter, context, session, logger } = setup(pages);
    const decorated = adapter.decorate(session, context);

    await expect(decorated.variant?.load()).resolves.toEqual(allIds);
    await expect(decorated.deadlines?.load()).resolves.toEqual([
      {
        at: nativeDeadline.at,
        formatHeaderLabel: expect.any(Function) as (nowMs: number) => string | undefined,
        title: "Дедлайн",
      },
    ]);
    const prefix = "Unable to resolve the HSE group";
    const messages: readonly unknown[] = logger.warn.mock.calls.flat();
    const isExpected = (message: unknown) =>
      retries ? String(message).startsWith(`${prefix}: `) : message === `${prefix}.`;
    expect(messages).toHaveLength(1);
    expect(messages.every((message) => isExpected(message))).toBe(true);
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(user.login);
  });

  test.each([
    { name: "a different contest", html: group("Тестов А. Б.", ["7", "11"], "899") },
    { name: "an invalid variant cell", html: group("Тестов А. Б.", ["7", "–"]) },
    { name: "an assignment unavailable in eJudge", html: group("Тестов А. Б.", ["7", "99"]) },
  ])("keeps all judge problems for $name", async ({ html }) => {
    const { adapter, context, session } = setup({ "/hse/261/": html });
    const decorated = adapter.decorate(session, context);

    await expect(decorated.variant?.load()).resolves.toEqual(allIds);
  });

  test("does not fetch a group for an unknown login", async () => {
    const { adapter, context, session, requestPaths } = setup();
    const decorated = adapter.decorate(session, {
      ...context,
      user: { ...user, login: "synthetic" },
    });

    expect(decorated.variant).toBeUndefined();
    await decorated.status();
    expect(requestPaths()).toEqual([]);
  });

  test("propagates cancellation and can try again", async () => {
    const { adapter, context, session, logger } = setup();
    const decorated = adapter.decorate(session, context);
    const abort = new AbortController();
    const cancelled = decorated.variant?.load(abort.signal);

    abort.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    await expect(decorated.variant?.load()).resolves.toEqual(["1", "3"]);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  test("selects group 2610 when only its row matches", async () => {
    const { adapter, context, session, requestPaths } = setup({
      "/hse/261/": other,
      "/hse/2610/": group("Тестов А. Б.", ["8"]),
    });
    const decorated = adapter.decorate(session, context);

    await expect(decorated.variant?.load()).resolves.toEqual(["2"]);
    expect(requestPaths()).toEqual(["/hse/261/", "/hse/2610/"]);
  });

  test("keeps a second feature query active when the first query is aborted", async () => {
    const { adapter, context, session, requestPaths } = setup();
    const decorated = adapter.decorate(session, context);
    const abort = new AbortController();
    const cancelled = decorated.variant?.load(abort.signal);
    const deadlines = decorated.deadlines?.load();

    abort.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    await expect(deadlines).resolves.toEqual([
      {
        at: nativeDeadline.at,
        formatHeaderLabel: expect.any(Function) as (nowMs: number) => string | undefined,
        title: "Дедлайн",
      },
    ]);
    expect(requestPaths()).toEqual(["/hse/261/", "/hse/2610/"]);
  });

  test("reports a failed judge status instead of an empty variant", async () => {
    const { adapter, context, session } = setup();
    const status = vi.fn<ContestSession["status"]>().mockRejectedValue(new Error(user.login));
    const decorated = adapter.decorate({ ...session, status }, context);

    await expect(decorated.variant?.load()).rejects.toThrow(user.login);
    await expect(decorated.status()).rejects.toThrow(user.login);
  });

  test.each([{ status: 503 }, new Error(user.login)])(
    "retries a shared group lookup after a temporary failure (%j)",
    async (failure) => {
      const pages: Record<string, PageResponse> = { "/hse/2610/": failure };
      const { adapter, context, session, requestPaths } = setup(pages);
      const decorated = adapter.decorate(session, context);

      await expect(
        Promise.all([decorated.variant?.load(), decorated.deadlines?.load()]),
      ).resolves.toEqual([
        allIds,
        [
          {
            at: nativeDeadline.at,
            formatHeaderLabel: expect.any(Function) as (nowMs: number) => string | undefined,
            title: "Дедлайн",
          },
        ],
      ]);
      expect(requestPaths()).toEqual(["/hse/261/", "/hse/2610/"]);

      delete pages["/hse/2610/"];
      await expect(decorated.variant?.load()).resolves.toEqual(allIds);
      const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_001);
      try {
        await adapter.refreshGroup(instance, user);
      } finally {
        clock.mockRestore();
      }
      await expect(decorated.variant?.load()).resolves.toEqual(["1", "3"]);
      expect(requestPaths()).toEqual(["/hse/261/", "/hse/261/", "/hse/2610/", "/hse/2610/"]);
    },
  );

  test("loads the variant when the public deadline is unavailable", async () => {
    const { adapter, context, session } = setup({ "/hse/261/": match.replace(" MSK", " UTC") });
    const decorated = adapter.decorate(session, context);

    await expect(decorated.variant?.load()).resolves.toEqual(["1", "3"]);
    await expect(decorated.deadlines?.load()).resolves.toEqual([
      {
        at: nativeDeadline.at,
        formatHeaderLabel: expect.any(Function) as (nowMs: number) => string | undefined,
        title: "Дедлайн",
      },
    ]);
  });

  test("loads the public deadline when a variant cell is incomplete", async () => {
    const { adapter, context, session } = setup({ "/hse/261/": group("Тестов А. Б.", ["7", "–"]) });
    const withoutNative = {
      ...session,
      deadlines: {
        load: vi.fn<NonNullable<ContestSession["deadlines"]>["load"]>().mockResolvedValue([]),
      },
    };
    const decorated = adapter.decorate(withoutNative, context);

    await expect(decorated.variant?.load()).resolves.toEqual(allIds);
    await expect(decorated.deadlines?.load()).resolves.toEqual([
      {
        at: 1_797_058_800_000,
        publication: { confirmedAt: expect.any(Number) as number, stale: false },
        formatHeaderLabel: expect.any(Function) as (nowMs: number) => string | undefined,
        title: "Дедлайн",
      },
    ]);
  });

  test("keeps each deadline of the judge with its own problem", async () => {
    const { adapter, context, session } = setup();
    session.deadlines.load.mockResolvedValue([
      { ...nativeDeadline, at: 1000, problemId: problemId("1") },
      { ...nativeDeadline, at: 9000, problemId: problemId("2") },
    ]);
    const deadlines = await adapter.decorate(session, context).deadlines?.load();
    expect(deadlines).toMatchObject([
      { at: 1000, problemId: problemId("1") },
      { at: 9000, problemId: problemId("2") },
    ]);
    expect(deadlines?.some(({ blocksSubmission }) => blocksSubmission === true)).toBe(false);
  });

  test("keeps the judge's name of a directly opened problem until a status names it", async () => {
    const { adapter, context, session } = setup({}, [
      { id: problemId("1"), shortName: "02-7" },
      { id: problemId("2"), shortName: "03-7" },
      { id: problemId("3"), shortName: "02-8" },
    ]);
    session.problem.mockImplementation(async (id: string) => {
      await Promise.resolve();
      return { id, shortName: id === "3" ? "02-8" : "02-7" };
    });
    const view = adapter.decorate(session, context);
    await expect(view.problem(problemId("1"))).resolves.toMatchObject({ shortName: "02-7" });
    await view.status();
    await expect(view.problem(problemId("1"))).resolves.toMatchObject({ shortName: "02-7" });
    await expect(view.problem(problemId("3"))).resolves.toMatchObject({ shortName: "8" });
  });

  test.each([
    { status: 408, kind: "timeout", retryable: true },
    { status: 429, kind: "rateLimited", retryable: true },
    { status: 503, kind: "protocol", retryable: true },
  ])("names HTTP $status of the group page as the judge provider does", async (failure) => {
    const { status, ...expected } = failure;
    const { adapter, context, session } = setup({ "/hse/261/": { status } });
    const error = await rejectionOf(adapter.decorate(session, context).standings?.load());
    expect(error).toMatchObject({ ...expected, httpStatus: status });
  });

  test("reports a missing stream page as not found", async () => {
    const { adapter, context } = setup({ "/hse/": { status: 404 } });
    const error = await rejectionOf(adapter.catalog(context).load());
    expect(error).toMatchObject({ kind: "notFound", httpStatus: 404 });
  });

  test("computes HSE deadline header labels across all three boundaries", () => {
    const deadline = Date.UTC(2026, 11, 26, 7, 0);
    const week = 7 * 24 * 3600 * 1000;
    expect(hseDeadlineHeaderLabel(deadline, deadline - 1)).toBeUndefined();
    expect(hseDeadlineHeaderLabel(deadline, deadline)).toMatch(/^До .+ со штрафом ×0,75$/u);
    const day = 24 * 3600 * 1000;
    expect(hseDeadlineHeaderLabel(deadline, deadline + week - day)).toMatch(
      /^До .+ со штрафом ×0,75$/u,
    );
    expect(hseDeadlineHeaderLabel(deadline, deadline + week - day + 1000)).toBe(
      "Осталось 23:59:59 для загрузки со штрафом ×0,75",
    );
    expect(hseDeadlineHeaderLabel(deadline, deadline + week - 3_601_000)).toBe(
      "Осталось 1:00:01 для загрузки со штрафом ×0,75",
    );
    expect(hseDeadlineHeaderLabel(deadline, deadline + week - 1)).toBe(
      "Осталось 0:00:01 для загрузки со штрафом ×0,75",
    );
    expect(hseDeadlineHeaderLabel(deadline, deadline + week)).toBe("Загрузка со штрафом ×0,5");
  });

  test("rejects a failed public catalog request with its HTTP status", async () => {
    const { adapter, context, logger } = setup({ "/hse/": { status: 503 } });

    await expect(adapter.catalog(context).load()).rejects.toMatchObject({
      kind: "protocol",
      message: "protocol (HTTP 503)",
      requestDiagnostic: {
        operation: "hse-catalog",
        resource: "http://localhost:8080/hse/",
        status: 503,
      },
    });
    expect(logger.warn.mock.calls).toEqual([["Unable to load the HSE stream catalog."]]);
  });

  test("retains the ordinary catalog transport reason only in the local diagnostic", async () => {
    const { adapter, context, logger } = setup({
      "/hse/": new Error("Connection reset by peer · SID=fixture-secret"),
    });
    const error = await rejectionOf(adapter.catalog(context).load());

    expect(isProviderError(error)).toBe(true);
    expect(error).toMatchObject({
      message:
        "protocol (No safe diagnostic details available on http://localhost:8080/hse/ by hse-catalog)",
      uiDiagnostic:
        "Connection reset by peer · SID=[скрыто] on http://localhost:8080/hse/ by hse-catalog",
      requestDiagnostic: {
        resource: "http://localhost:8080/hse/",
        operation: "hse-catalog",
      },
    });
    expect(logger.warn.mock.calls).toEqual([["Unable to load the HSE stream catalog."]]);
  });

  test("reports a successful response that is not the course page", async () => {
    const stub = "<h1>Service unavailable</h1>";
    const { adapter, context, session } = setup({
      "/hse/": stub,
      "/hse/261/": stub,
      "/hse/2610/": stub,
    });
    const decorated = adapter.decorate(session, context);

    await expect(adapter.catalog(context).load()).rejects.toMatchObject({
      kind: "protocol",
      uiDiagnostic: "Unrecognized page structure on http://localhost:8080/hse/ by hse-catalog",
    });
    await expect(decorated.standings?.isAvailable?.()).rejects.toMatchObject({
      kind: "protocol",
      uiDiagnostic: "Unrecognized page structure on http://localhost:8080/hse/2610/ by hse-group",
    });
    await expect(decorated.variant?.load()).resolves.toEqual(allIds);
  });

  test("asks for the title again after a failure or a cancelled wait", async () => {
    const pages: Record<string, PageResponse> = { "/hse/": { status: 503 } };
    const { adapter, context, requestPaths } = setup(pages);
    const load = async (signal?: AbortSignal) =>
      await adapter.loadTitle({ instance, contestId: "831" }, context.transport, signal);

    await expect(load(AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    expect(requestPaths()).toEqual([]);

    const abort = new AbortController();
    const cancelled = load(abort.signal);
    const waiting = load();
    abort.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    await expect(waiting).rejects.toMatchObject({ httpStatus: 503 });
    expect(requestPaths()).toEqual(["/hse/"]);

    delete pages["/hse/"];
    await adapter.stream(context).read(undefined, true);
    await expect(load()).resolves.toBe("Поток");
  });

  test("keeps the judge's names of problems that share a number", async () => {
    const { adapter, context, session } = setup({}, [
      { id: problemId("1"), shortName: "02-7" },
      { id: problemId("2"), shortName: "03-7" },
      { id: problemId("3"), shortName: "02-11" },
    ]);
    const view = adapter.decorate(session, context);
    session.problem.mockResolvedValue({ id: problemId("1"), shortName: "02-7" });

    expect(labels(await view.status())).toEqual(["02-7", "03-7", "11"]);
    await expect(view.problem(problemId("1"))).resolves.toMatchObject({ shortName: "02-7" });
  });

  test("refuses to guess the column of an ambiguous result and counts only shown cells", async () => {
    const { adapter, context, session } = setup({
      "/hse/261/": groupPage(
        scheduleRow("Тестов А. Б.", [
          ["7", "ok_0"],
          ["99", "ac_0"],
        ]),
      ),
    });
    const { standings } = adapter.decorate(session, context);

    await expect(standings?.load(undefined, problems)).resolves.toMatchObject({
      rows: [{ solved: 1, cells: [{ problemId: "1" }] }],
    });
    await expect(
      standings?.load(undefined, [
        { id: problemId("1"), shortName: "02-7" },
        { id: problemId("2"), shortName: "03-7" },
      ]),
    ).rejects.toMatchObject({ kind: "protocol", message: "protocol (ambiguous_problem)" });
  });
});

test("shares the resolved group across variants and standings and uses only published verdicts", async () => {
  const full = ["4", "5", "6", "7", "8", "9", "10"].map((id) => ({
    id: problemId(id),
    shortName: `02-${id}`,
  }));
  const own = scheduleRow("Тестов А. Б.", [
    ["4", "ok_0"],
    ["5", "ac_1"],
    ["7", "rj_0"],
    ["8", "dq"],
    ["9", "unknown"],
    ["10"],
    ["6"],
  ]);
  const other = scheduleRow("Другой А. Б.", [
    ["9", "ok_1"],
    ["8", "ac_0"],
  ]);
  const { adapter, context, session, requestPaths } = setup(
    { "/hse/261/": groupPage(own + other) },
    full,
  );
  const load = vi.fn();
  const rawRun = {
    id: runId("5"),
    problemId: problemId("4"),
    verdict: { kind: "WA" },
    submittedAt: 0,
  } as const;
  session.runs.mockResolvedValue([rawRun]);
  const decorated = adapter.decorate({ ...session, standings: { load } }, context);
  const [variant, isAvailable] = await Promise.all([
    decorated.variant?.load(undefined, full),
    decorated.standings?.isAvailable?.(),
  ]);
  expect(variant).toEqual(["4", "5", "7", "8", "9", "10", "6"]);
  expect(isAvailable).toBe(true);
  const table = await decorated.standings?.load(undefined, full);
  if (table === undefined) {
    throw new Error("Expected the published standings");
  }
  expect(table.problems.map(({ shortName }) => shortName)).toEqual([
    "4",
    "5",
    "6",
    "7",
    "8",
    "9",
    "10",
  ]);
  expect(
    table.rows.map(({ place, solved, isCurrentUser }) => [place, solved, isCurrentUser]),
  ).toEqual([
    ["1", 3, true],
    ["2", 2, false],
  ]);
  expect(table.rows[0]?.cells).toEqual([
    { problemId: "4", verdict: { kind: "OK" } },
    { problemId: "5", verdict: { kind: "AC" } },
    { problemId: "7", verdict: { kind: "RJ" } },
    { problemId: "8", verdict: { kind: "DQ" } },
  ]);
  expect(table.rows[1]?.cells).toEqual([
    { problemId: "9", verdict: { kind: "OK" } },
    { problemId: "8", verdict: { kind: "AC" } },
  ]);
  expect(requestPaths()).toEqual(["/hse/261/", "/hse/2610/"]);
  expect(load).not.toHaveBeenCalled();
  expect(session.runs).not.toHaveBeenCalled();
  expect(session.status).not.toHaveBeenCalled();
  await expect(decorated.runs({})).resolves.toMatchObject([{ verdict: { kind: "WA" } }]);
});

test("reloads an expired group on the next visit and shares the new variant and results", async () => {
  const hour = 60 * 60 * 1000;
  const now = vi.spyOn(Date, "now").mockReturnValue(0);
  try {
    const pages = { "/hse/261/": groupPage(scheduleRow("Тестов А. Б.", [["7", "ok_0"]])) };
    const { adapter, context, session, requestPaths } = setup(pages);
    const open = () => adapter.decorate(session, context);
    const first = open();
    await expect(first.variant?.load(undefined, problems)).resolves.toEqual(["1"]);
    await expect(first.standings?.load(undefined, problems)).resolves.toMatchObject({
      rows: [{ solved: 1 }],
    });

    pages["/hse/261/"] = groupPage(scheduleRow("Тестов А. Б.", [["8", "rj_0"]]));
    now.mockReturnValue(hour - 1);
    expect(adapter.isGroupExpired(instance, user)).toBe(false);
    await expect(open().variant?.load(undefined, problems)).resolves.toEqual(["1"]);
    now.mockReturnValue(hour);
    expect(adapter.isGroupExpired(instance, user)).toBe(true);
    expect(requestPaths()).toEqual(["/hse/261/", "/hse/2610/"]);

    const reopened = open();
    await expect(
      Promise.all([
        reopened.variant?.load(undefined, problems),
        reopened.standings?.load(undefined, problems),
      ]),
    ).resolves.toEqual([
      ["2"],
      expect.objectContaining({ rows: [expect.objectContaining({ solved: 1 })] }),
    ]);
    expect(requestPaths()).toEqual(["/hse/261/", "/hse/261/", "/hse/2610/", "/hse/2610/"]);
    expect(adapter.isGroupExpired(instance, user)).toBe(false);
  } finally {
    now.mockRestore();
  }
});

test("rechecks missing membership after an hour and drops expired results if membership disappears", async () => {
  const hour = 60 * 60 * 1000;
  const now = vi.spyOn(Date, "now").mockReturnValue(0);
  try {
    const pages = { "/hse/261/": other };
    const { adapter, context, session, requestPaths } = setup(pages);
    const nativeStandings = { load: vi.fn() };
    const open = () => adapter.decorate({ ...session, standings: nativeStandings }, context);
    await expect(open().standings?.isAvailable?.()).resolves.toBe(false);

    pages["/hse/261/"] = groupPage(scheduleRow("Тестов А. Б.", [["7", "ok_0"]]));
    now.mockReturnValue(hour - 1);
    await expect(open().standings?.isAvailable?.()).resolves.toBe(false);
    now.mockReturnValue(hour);
    await expect(open().standings?.isAvailable?.()).resolves.toBe(true);

    pages["/hse/261/"] = other;
    now.mockReturnValue(2 * hour);
    await expect(open().standings?.load()).resolves.toMatchObject({ rows: [] });
    await expect(open().standings?.isAvailable?.()).resolves.toBe(false);
    expect(requestPaths()).toHaveLength(6);
    expect(nativeStandings.load).not.toHaveBeenCalled();
    expect(session.status).not.toHaveBeenCalled();
    expect(session.runs).not.toHaveBeenCalled();
  } finally {
    now.mockRestore();
  }
});

test("does not offer an absent group table or fall back to the judge table", async () => {
  const missing = setup({ "/hse/261/": group("Тестов А. Б.", ["7"], "999") });
  const load = vi.fn();
  const absent = missing.adapter.decorate(
    { ...missing.session, standings: { load } },
    missing.context,
  );
  await expect(absent.standings?.isAvailable?.()).resolves.toBe(false);
  expect(load).not.toHaveBeenCalled();
});

test.each([
  { failure: { status: 403 }, detail: "HTTP 403", kind: "forbidden" },
  { failure: { status: 429 }, detail: "HTTP 429", kind: "rateLimited" },
  { failure: { status: 502 }, detail: "HTTP 502" },
  { failure: new TypeError("Failed to fetch"), detail: "Failed to fetch" },
  { failure: new Error(user.login), detail: "No safe diagnostic details available" },
])(
  "reports a safe reason when published results fail ($detail)",
  async ({ failure, detail, kind = "protocol" }) => {
    const { adapter, session, context } = setup({ "/hse/261/": failure });
    const decorated = adapter.decorate(session, context);
    const expected =
      "status" in failure
        ? {
            kind,
            message: `${kind} (${detail})`,
            requestDiagnostic: {
              operation: "hse-group",
              resource: "http://localhost:8080/hse/261/",
              status: failure.status,
            },
          }
        : { message: `${kind} (${detail} on http://localhost:8080/hse/261/ by hse-group)` };

    await expect(decorated.standings?.isAvailable?.()).rejects.toMatchObject(expected);
    await expect(decorated.standings?.load()).rejects.toMatchObject(expected);
    await expect(decorated.variant?.load(undefined, problems)).resolves.toEqual(allIds);
  },
);

test("shows the host's description of a transport failure without adding it to logs", async () => {
  const failure = providerError({ kind: "offline", retryable: false }, null, {
    reason: "transport_error",
  });
  const describeError = vi.fn<DescribeError>().mockReturnValue({
    code: "offline (transport_error)",
    detail: "offline (Connection closed early)",
  });
  const { adapter, context, logger, session } = setup(
    { "/hse/261/": failure },
    problems,
    describeError,
  );
  const error = await rejectionOf(adapter.decorate(session, context).standings?.load());

  expect(describeError).toHaveBeenCalledWith(failure);
  expect(error).toMatchObject({
    message: "offline (offline (transport_error) on http://localhost:8080/hse/261/ by hse-group)",
    uiDiagnostic:
      "offline (Connection closed early) on http://localhost:8080/hse/261/ by hse-group",
    requestDiagnostic: { resource: "http://localhost:8080/hse/261/", operation: "hse-group" },
  });
  expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
    `Unable to resolve the HSE group: ${(error as Error).message}`,
  );
  expect(JSON.stringify(logger.warn.mock.calls)).not.toContain("Connection closed early");
});

test("uses provider samples once, preserving spaces, empty output and unmatched HTML", async () => {
  const { adapter, session, context } = setup();
  const samples = [
    { input: "  2 3\n", expected: "5\n" },
    { input: "<&", expected: "" },
  ];
  const before = "<p>Example <b>text</b></p>";
  const after = "<p>Notes</p><pre>extra</pre><h3>Examples</h3><h4>Input</h4><pre>incomplete</pre>";
  session.statement.mockResolvedValue({
    format: "html",
    samples,
    body: fixtureHtml(
      `${
        before
      }<h3>Examples</h3><h4>Input</h4><pre>  2 3\n</pre><h4>Output</h4><pre>5\n</pre><h4>Input</h4><pre>&lt;&amp;</pre><h4>Output</h4><pre></pre>${
        after
      }`,
    ),
  });
  const result = await adapter.decorate(session, context).statement(problemId("1"));
  expect(result).toEqual({ format: "html", samples, body: before + after });
});

test("opts HSE into verdict labels while leaving judge scores on the original data", async () => {
  const { adapter, context, session } = setup();
  const run = {
    id: runId("5"),
    problemId: problemId("1"),
    submittedAt: 0,
    verdict: { kind: "PT" },
    score: 1,
    protocolDepth: "verdict",
  } as const;
  session.runs.mockResolvedValue([run]);
  session.run.mockResolvedValue(run);
  const displayed = adapter.decorate(session, context);

  await expect(displayed.status()).resolves.toMatchObject({
    showScores: false,
  });
  await expect(displayed.runs({})).resolves.toEqual([{ ...run, showScores: false }]);
  await expect(displayed.run(run.id)).resolves.toEqual({
    ...run,
    showScores: false,
  });
  await expect(session.runs()).resolves.toEqual([run]);
  await expect(session.run()).resolves.toEqual(run);
});

const describeUiFailure = (error: unknown): string | undefined =>
  isProviderError(error) ? error.uiDiagnostic : undefined;

test.each([
  { kind: "timeout", detail: { timeoutMs: 8000 }, code: "timeout (8000 ms)" },
  { kind: "forbidden", detail: { httpStatus: 403 }, code: "forbidden (HTTP 403)" },
  {
    kind: "rateLimited",
    detail: { httpStatus: 429, retryAfterMs: 30_000, retryAt: 1_999_999_999_000 },
    code: "rateLimited (HTTP 429)",
  },
] as const)("keeps the $kind details of the transport", async ({ kind, detail, code }) => {
  const failure = providerError({ kind, retryable: true }, "fixture-secret", detail);
  const { adapter, context } = setup({ "/hse/": failure });
  const error = await rejectionOf(adapter.catalog(context).load());

  expect(error).toMatchObject({ kind, retryable: false, message: code, ...detail });
  expect(describeUiFailure(error)).toBe(`${code} on http://localhost:8080/hse/ by hse-catalog`);
});

const leaky =
  "Socket closed · api_token=FAKE · sessionToken=FAKE · Cookie=auth=FAKE · Authorization=Basic FAKE";

test.each<{ readonly name: string; readonly failure: Error; readonly describe?: DescribeError }>([
  { name: "a plain error", failure: new Error(leaky) },
  {
    name: "a provider error with free text",
    failure: providerError({ kind: "offline", retryable: true }, null, {
      reason: "SID=FAKE",
      uiDiagnostic: leaky,
      userMessage: "Сервер закрыл соединение, SID=FAKE",
    }),
  },
  {
    name: "a careless host callback",
    failure: new Error("ignored"),
    describe: () => ({ code: leaky, detail: leaky }),
  },
])("hides credentials of $name on the screen and in logs", async ({ failure, describe }) => {
  const { adapter, context, session } = setup(
    { "/hse/": failure, "/hse/261/": failure },
    problems,
    describe,
  );
  const errors = [
    await rejectionOf(adapter.catalog(context).load()),
    await rejectionOf(adapter.decorate(session, context).standings?.load()),
  ];

  for (const error of errors) {
    if (!isProviderError(error)) {
      throw new Error("Expected a provider error");
    }
    const { message, uiDiagnostic, userMessage } = error;
    expect([message, uiDiagnostic, userMessage].join("\n")).not.toContain("FAKE");
    expect(uiDiagnostic).toMatch(
      /^Socket closed .+ on http:\/\/localhost:8080\/hse\/(?:261\/)? by hse-(?:catalog|group)$/u,
    );
  }
});

test("shows the transport's own explanation before its code", async () => {
  const failure = providerError({ kind: "offline", retryable: true }, null, {
    code: "redirect",
    uiDiagnostic: "Connection closed early (while reading the HTTP 200 body)",
    userMessage: "Сервер закрыл соединение",
  });
  const { adapter, context } = setup({ "/hse/": failure });

  await expect(adapter.catalog(context).load()).rejects.toMatchObject({
    message: "offline (offline (redirect) on http://localhost:8080/hse/ by hse-catalog)",
    uiDiagnostic:
      "Connection closed early (while reading the HTTP 200 body) on http://localhost:8080/hse/ by hse-catalog",
    userMessage: "Сервер закрыл соединение",
  });
});

test("the first failure schedules a retry and later failures preserve the last variant", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(0);
  try {
    const pages: Record<string, PageResponse> = { "/hse/261/": { status: 503 } };
    const { adapter, context, session, requestPaths } = setup(pages);
    const view = adapter.decorate(session, context);
    const hasRefreshed = async () => await adapter.refreshGroup(instance, user);
    expect(await hasRefreshed()).toBe(false);
    expect(requestPaths()).toEqual([]);
    expect(await view.variant?.load()).toEqual(allIds);
    now.mockReturnValue(59_999);
    expect(await hasRefreshed()).toBe(false);
    now.mockReturnValue(60_000);
    await expect(hasRefreshed()).rejects.toMatchObject({ httpStatus: 503 });
    delete pages["/hse/261/"];
    now.mockReturnValue(179_999);
    expect(await hasRefreshed()).toBe(false);
    now.mockReturnValue(180_000);
    expect(await hasRefreshed()).toBe(true);
    expect(await view.variant?.load()).toEqual(["1", "3"]);
    expect(await hasRefreshed()).toBe(false);
    now.mockReturnValue(4_000_000);
    pages["/hse/261/"] = { status: 503 };
    expect(await view.variant?.load()).toEqual(["1", "3"]);
    await expect(view.standings?.isAvailable?.()).rejects.toMatchObject({ httpStatus: 503 });
    delete pages["/hse/261/"];
    now.mockReturnValue(4_060_000);
    expect(await hasRefreshed()).toBe(true);
    await view.standings?.isAvailable?.();
  } finally {
    now.mockRestore();
  }
});

test("respects the server retry time even for a manual group read", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(0);
  try {
    const pages: Record<string, PageResponse> = {
      "/hse/261/": providerError({ kind: "rateLimited", retryable: false }, null, {
        retryAt: 120_000,
      }),
    };
    const { adapter, context, session, requestPaths } = setup(pages);
    const view = adapter.decorate(session, context);
    await view.variant?.load();
    delete pages["/hse/261/"];
    now.mockReturnValue(90_000);
    expect(await adapter.refreshGroup(instance, user)).toBe(false);
    expect(await view.variant?.load()).toEqual(allIds);
    expect(requestPaths()).toHaveLength(2);
    now.mockReturnValue(120_000);
    expect(await adapter.refreshGroup(instance, user)).toBe(true);
  } finally {
    now.mockRestore();
  }
});
