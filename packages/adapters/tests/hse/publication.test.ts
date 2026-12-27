// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { type AdapterContext, type ContestSession, problemId } from "@better-judge/contract";

import { createHseAdapter } from "../../src/hse/hse-adapter.ts";

const instance = { origin: "https://judge.example", entryPath: "/new-client" };
const user = { id: "1", login: "hse26942", displayName: "Тестов Альфа" };
const problems = ["7", "8"].map((shortName) => ({ id: problemId(shortName), shortName }));
const link = (id: string, title: string) => `<a href="/new-client?contest_id=${id}">${title}</a>`;
const tab = (id: string, number: string, day = "12") => `
<a href="#hw${id}">ДЗ</a><div id="block_hw${id}">
<div class="main"><h1>ДЗ</h1>${link(id, "ДЗ")}
<h2>Крайний срок загрузки в систему</h2><p>${day} декабря 2026 10:00 MSK</p></div>
<div class="schedule"><table><tr><td class="student">Тестов А.</td>
<td>${number}</td><td class="dot"></td></tr></table></div></div>`;

const setup = () => {
  const page = { status: 200, html: tab("1", "7") + tab("2", "8"), retry: "" };
  const send = vi.fn<AdapterContext["transport"]["send"]>(async ({ url }) => ({
    status: page.status,
    url,
    headers: new Headers({ "Retry-After": page.retry }),
    text: async () => page.html,
    bytes: vi.fn(),
  }));
  const context: AdapterContext = { instance, user, transport: { kind: "fetch", send } };
  const adapter = createHseAdapter({ testOrigin: instance.origin, logger: { warn: vi.fn() } });
  const session = (contestId: string, student = user) =>
    adapter.decorate({ ref: { instance, contestId }, user: student } as ContestSession, {
      ...context,
      user: student,
    });
  const variant = (id = "1") => session(id).variant?.load(undefined, problems);
  const title = (contestId: string) =>
    adapter.loadTitle({ instance, contestId }, context.transport);
  return { adapter, page, send, session, variant, title, catalog: adapter.catalog(context) };
};

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
});
afterEach(() => {
  vi.useRealTimers();
});

test("catalog and titles share the server pause, recovery and expiry", async () => {
  const { catalog, title, page, send } = setup();
  page.status = 503;
  page.retry = "600";
  await expect(catalog.load()).rejects.toMatchObject({ httpStatus: 503 });
  page.status = 200;
  page.html = link("1", "A") + link("2", "B");
  await expect(title("1")).rejects.toMatchObject({ httpStatus: 503 });
  vi.setSystemTime(599_999);
  await expect(title("2")).rejects.toMatchObject({ httpStatus: 503 });
  expect(send).toHaveBeenCalledTimes(1);
  vi.setSystemTime(600_000);
  expect(await title("2")).toBe("B");
  await catalog.load();
  expect(send).toHaveBeenCalledTimes(2);
  page.html = link("2", "C");
  vi.setSystemTime(4_200_000);
  expect(await title("2")).toBe("C");
});

test("keeps known numbers with absent or conflicting titles without guessing a title", async () => {
  const { catalog, title, page } = setup();
  page.html = link("1", "A") + link("1", "B") + link("2", "");
  expect((await catalog.load()).map(({ ref }) => ref.contestId)).toEqual(["1", "2"]);
  expect(await title("1")).toBeNull();
  expect(await title("2")).toBeNull();
});
