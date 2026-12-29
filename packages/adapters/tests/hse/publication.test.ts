// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { type AdapterContext, type ContestSession, problemId } from "@better-judge/contract";

import type { DeadlineStorage } from "../../src/hse/deadline-storage.ts";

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

const setup = (deadlineStorage?: DeadlineStorage) => {
  const page = { status: 200, html: tab("1", "7") + tab("2", "8"), retry: "" };
  const send = vi.fn<AdapterContext["transport"]["send"]>().mockResolvedValue({
    get status() {
      return page.status;
    },
    url: instance.origin,
    get headers() {
      return new Headers({ "Retry-After": page.retry });
    },
    get text() {
      return vi.fn<() => Promise<string>>().mockResolvedValue(page.html);
    },
    bytes: vi.fn<() => Promise<Uint8Array>>(),
  });
  const context: AdapterContext = { instance, user, transport: { kind: "fetch", send } };
  const adapter = createHseAdapter({
    ...(deadlineStorage !== undefined && { deadlineStorage }),
    testOrigin: instance.origin,
    logger: { warn: vi.fn() },
  });
  const session = (contestId: string, student = user) =>
    adapter.decorate({ ref: { instance, contestId }, user: student } as ContestSession, {
      ...context,
      user: student,
    });
  const variant = async (id = "1") => await session(id).variant?.load(undefined, problems);
  const title = async (contestId: string) =>
    await adapter.loadTitle({ instance, contestId }, context.transport);
  return { adapter, page, send, session, variant, title, catalog: adapter.catalog(context) };
};

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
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
test("one backoff per completed attempt across features and simultaneous timers", async () => {
  const { adapter, page, send, variant, session } = setup();
  page.status = 503;
  await variant();
  await variant("2");
  await session("2").deadlines?.load();
  await expect(session("1").standings?.isAvailable?.()).rejects.toMatchObject({ httpStatus: 503 });
  expect(send).toHaveBeenCalledTimes(1);
  vi.setSystemTime(60_000);
  await Promise.allSettled([
    adapter.refreshGroup(instance, user),
    adapter.refreshGroup(instance, user),
  ]);
  vi.setSystemTime(179_999);
  await variant();
  expect(send).toHaveBeenCalledTimes(2);
  vi.setSystemTime(180_000);
  page.status = 200;
  expect(await variant()).toEqual(["7"]);
  expect(send).toHaveBeenCalledTimes(3);
});

test("incomplete tabs keep only this student's confirmed values and recover", async () => {
  const { adapter, page, send, variant, session } = setup();
  const deadlines = async () => (await session("1").deadlines?.load()) ?? [];
  const first = (await deadlines())[0];
  vi.setSystemTime(3_600_000);
  page.html = `<a href="#hw1">ДЗ</a>${tab("2", "7")}`;
  expect(await variant()).toEqual(["7"]);
  expect(await variant("2")).toEqual(["7"]);
  expect((await deadlines())[0]).toMatchObject({
    at: first?.at,
    publication: { confirmedAt: 0, stale: true },
  });
  expect(await adapter.refreshGroup(instance, user)).toBe(false);
  expect(send).toHaveBeenCalledTimes(2);
  vi.setSystemTime(3_660_000);
  page.html = tab("1", "–", "?") + tab("2", "7");
  expect((await deadlines())[0]?.at).toBe(first?.at);
  expect(await variant()).toEqual(["7"]);
  const stranger = session("1", { ...user, id: "2", displayName: "Другой Студент" });
  expect(await stranger.variant?.load(undefined, problems)).toEqual(["7", "8"]);
  expect(await stranger.deadlines?.load()).toEqual([]);
  vi.setSystemTime(3_780_000);
  page.html = tab("1", "8", "13") + tab("2", "7");
  expect(await variant()).toEqual(["8"]);
  expect((await deadlines())[0]).toMatchObject({
    at: Number(first?.at) + 86_400_000,
    publication: { confirmedAt: 3_780_000, stale: false },
  });
});

test("clears an explicitly removed deadline and forgets a lost membership", async () => {
  const { session, page, variant } = setup();
  const view = session("1");
  await variant();
  vi.setSystemTime(3_600_000);
  page.html = tab("1", "7").replace("12 декабря 2026 10:00 MSK", "Без срока");
  expect(await view.deadlines?.load()).toEqual([]);
  vi.setSystemTime(7_200_000);
  page.html = tab("1", "8").replace("Тестов", "Другой");
  expect(await variant()).toEqual(["7", "8"]);
  vi.setSystemTime(10_800_000);
  page.status = 503;
  expect(await variant()).toEqual(["7", "8"]);
});

test("a missing link cannot erase a previous assignment or spoil a confirmed neighbor", async () => {
  const { adapter, page, session, variant } = setup();
  await variant();
  vi.setSystemTime(3_600_000);
  page.html = tab("2", "7", "13");
  expect(await variant()).toEqual(["7"]);
  const freshness = async (id: string) => (await session(id).deadlines?.load())?.[0]?.publication;
  expect(await freshness("1")).toBeUndefined();
  expect(session("1").publication?.snapshot()?.deadline).toBeUndefined();
  expect(await freshness("2")).toEqual({
    confirmedAt: 3_600_000,
    stale: false,
  });
  expect(await session("2").standings?.isAvailable?.()).toBe(true);
  expect(await session("1").standings?.isAvailable?.()).toBe(false);
  expect(adapter.groupSnapshot(instance, user)?.error).toBeUndefined();
});

test("a broken tab still marks the group partial and rejects missing standings", async () => {
  const { adapter, page, session, variant } = setup();
  await variant();
  vi.setSystemTime(3_600_000);
  page.html = `${tab("2", "7", "13")}<a href="#hw1">ДЗ</a><div id="block_hw1"><div class="main"><h1>ДЗ</h1></div></div>`;
  expect(await variant()).toEqual(["7"]);
  expect(await session("2").standings?.isAvailable?.()).toBe(true);
  await expect(session("1").standings?.isAvailable?.()).rejects.toMatchObject({ kind: "protocol" });
  expect(adapter.groupSnapshot(instance, user)?.error).toBeDefined();
});

test("appearing displayName still respects server Retry-After for the same group URL", async () => {
  const { send, session } = setup();
  const failure = {
    status: 503,
    url: instance.origin,
    headers: new Headers({ "Retry-After": "600" }),
    text: vi.fn<() => Promise<string>>(),
    bytes: vi.fn<() => Promise<Uint8Array>>(),
  };
  send.mockResolvedValue(failure);
  const nameless = session("1", { ...user, displayName: "" });
  await nameless.variant?.load(undefined, problems);
  expect(send).toHaveBeenCalledTimes(1);
  const named = session("1", user);
  await named.variant?.load(undefined, problems);
  expect(send).toHaveBeenCalledTimes(1);
});

test("waits for the longest Retry-After across ambiguous group addresses", async () => {
  const { send, session } = setup();
  const view = session("1", { ...user, login: "hse26142" });
  const failure = (retry: string) => ({
    status: 503,
    url: instance.origin,
    headers: new Headers({ "Retry-After": retry }),
    text: vi.fn<() => Promise<string>>(),
    bytes: vi.fn<() => Promise<Uint8Array>>(),
  });
  send.mockResolvedValueOnce(failure("10")).mockResolvedValueOnce(failure("600"));
  await view.variant?.load(undefined, problems);
  vi.setSystemTime(60_000);
  await view.publication?.retry();
  expect(send).toHaveBeenCalledTimes(2);
  vi.setSystemTime(600_000);
  await view.variant?.load(undefined, problems);
  expect(send).toHaveBeenCalledTimes(4);
});

test("keeps the original confirmation time of a variant through partial and failed reads", async () => {
  const { page, session, variant } = setup();
  const view = session("1");
  const freshness = () => view.publication?.snapshot()?.variant;
  await variant();
  expect(freshness()).toEqual({ confirmedAt: 0, stale: false });
  vi.setSystemTime(3_600_000);
  page.html = tab("1", "–", "13") + tab("2", "7");
  expect(await variant()).toEqual(["7"]);
  expect(freshness()).toEqual({ confirmedAt: 0, stale: true });
  vi.setSystemTime(3_660_000);
  page.status = 503;
  expect(await variant()).toEqual(["7"]);
  expect(freshness()).toEqual({ confirmedAt: 0, stale: true });
  page.status = 200;
  page.html = tab("1", "8") + tab("2", "7");
  await view.publication?.retry();
  expect(freshness()).toEqual({ confirmedAt: 3_660_000, stale: false });
});

test.each([
  ["Europe/Moscow", ""],
  ["Europe/Berlin", " МСК"],
])("shows the Moscow date across midnight in %s", async (zone, suffix) => {
  vi.stubEnv("TZ", zone);
  try {
    expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
    const { session, page } = setup();
    page.html = tab("1", "7", "26").replace("10:00 MSK", "00:30 MSK");
    const [note] = (await session("1").deadlines?.load()) ?? [];
    expect(note?.at).toBe(Date.UTC(2026, 11, 25, 21, 30));
    expect(note?.formatHeaderLabel?.(Date.UTC(2026, 11, 26))).toBe(
      `До 2 января, 00:30${suffix} со штрафом ×0,75`,
    );
    expect(note?.formatDate?.("short")).toBe(`26 дек, 00:30${suffix}`);
    expect(note?.formatDate?.("long")).toBe(`26 декабря, 00:30${suffix}`);
  } finally {
    vi.unstubAllEnvs();
  }
});

const withoutDeadline = tab("2", "8").replace("12 декабря 2026 10:00 MSK", "Без срока");

const seedCache = async () => {
  const first = setup(localStorage);
  first.page.html = tab("1", "7") + withoutDeadline;
  const [note] = (await first.session("1").deadlines?.load()) ?? [];
  const key = localStorage.key(0) ?? "";
  expect(key).not.toContain(user.login);
  expect(key).not.toContain(user.displayName);
  expect(JSON.parse(localStorage.getItem(key) ?? "{}")).toEqual({
    url: `${instance.origin}/hse/269/`,
    homeworks: [
      { contestId: "1", deadlineAt: note?.at, deadlineConfirmedAt: 0, noDeadline: false },
      { contestId: "2", deadlineAt: null, deadlineConfirmedAt: 0, noDeadline: true },
    ],
  });
  return note?.at;
};

const publicationFor = (view: ContestSession) => view.publication?.snapshot();

test("persists only confirmed public dates and no-deadline markers, scoped to the participant", async () => {
  const at = await seedCache();
  vi.setSystemTime(3_600_000);
  const next = setup(localStorage);
  next.page.status = 503;
  const view = next.session("1");
  const state = () => view.publication?.snapshot()?.deadline;
  expect(state()).toBeUndefined();
  expect(await view.deadlines?.load()).toMatchObject([
    { at, publication: { confirmedAt: 0, stale: true } },
  ]);
  const stale = { confirmedAt: 0, stale: true, reason: { kind: "http", status: 503 } };
  expect(state()).toEqual({ kind: "date", ...stale });
  expect(publicationFor(next.session("2"))?.deadline).toEqual({ kind: "none", ...stale });
  expect(publicationFor(view)?.variant).toBeUndefined();
  await expect(view.standings?.load()).rejects.toMatchObject({ httpStatus: 503 });
  const other = next.session("1", { ...user, id: "2" });
  expect(await other.deadlines?.load()).toEqual([]);
  expect(publicationFor(other)?.deadline).toMatchObject({ kind: "unknown" });
  next.page.status = 200;
  next.page.html = tab("1", "7", "14");
  await view.publication?.retry();
  expect(state()).toEqual({ kind: "date", confirmedAt: 3_600_000, stale: false });
  expect(publicationFor(next.session("2"))?.deadline).toBeUndefined();
});

test("keeps an explicit no-deadline marker through a broken date and clears it on lost membership", async () => {
  const { page, session } = setup(localStorage);
  page.html = withoutDeadline;
  const view = session("2");
  const state = () => view.publication?.snapshot()?.deadline;
  await view.deadlines?.load();
  expect(state()).toEqual({ kind: "none", confirmedAt: 0, stale: false });
  vi.setSystemTime(3_600_000);
  page.html = tab("2", "8", "?") + tab("1", "–");
  await view.deadlines?.load();
  expect(state()).toEqual({ kind: "none", confirmedAt: 0, stale: true, reason: { kind: "date" } });
  expect(session("1").publication?.snapshot()?.deadline).toMatchObject({
    kind: "date",
    stale: false,
  });
  expect(session("3").publication?.snapshot()?.deadline).toBeUndefined();
  page.html = withoutDeadline.replace("Тестов", "Другой");
  await view.publication?.retry();
  expect(state()).toEqual({ kind: "unknown", reason: { kind: "absent" } });
  expect(localStorage).toHaveLength(0);
});

test.each([
  ["{", "malformed"],
  [JSON.stringify({ url: "https://other.example/hse/269/", homeworks: [] }), "foreign"],
  [
    JSON.stringify({
      url: `${instance.origin}/hse/269/`,
      homeworks: [{ contestId: "1", deadlineAt: "42", noDeadline: false, deadlineConfirmedAt: 0 }],
    }),
    "invalid",
  ],
])("ignores unusable cached deadlines (%s, %s)", async (raw) => {
  await setup(localStorage).variant();
  localStorage.setItem(localStorage.key(0) ?? "", raw);
  const { page, session } = setup(localStorage);
  page.html = "Maintenance";
  const view = session("1");
  expect(await view.deadlines?.load()).toEqual([]);
  expect(view.publication?.snapshot()?.deadline).toEqual({
    kind: "unknown",
    reason: { kind: "structure" },
  });
});

const blocked = () => {
  throw new Error("blocked");
};

test("storage failures do not interrupt a successful read", async () => {
  const { session } = setup({ removeItem: blocked, getItem: blocked, setItem: blocked });
  expect(await session("1").deadlines?.load()).toHaveLength(1);
});

test.each([
  [new DOMException("Timed out", "TimeoutError"), { kind: "timeout", timeoutMs: 8000 }],
  [new TypeError("Failed to fetch."), { kind: "network", message: "Failed to fetch" }],
  [new TypeError("Failed SID=private"), { kind: "network", message: "Failed SID=[скрыто]" }],
])("exposes a safe deadline failure for %s", async (failure, reason) => {
  const { send, session } = setup();
  send.mockRejectedValueOnce(failure);
  const view = session("1");
  await view.deadlines?.load();
  expect(view.publication?.snapshot()?.deadline).toEqual({ kind: "unknown", reason });
});

const nameless = { ...user, displayName: user.login };

test("explains an unknown deadline to a participant without a name and keeps dates confirmed by name", async () => {
  await seedCache();
  const saved = localStorage.getItem(localStorage.key(0) ?? "");
  const view = setup(localStorage).session("1", nameless);
  expect(await view.deadlines?.load()).toEqual([]);
  expect(view.publication?.snapshot()?.deadline).toEqual({
    kind: "unknown",
    reason: { kind: "absent" },
  });
  expect(localStorage.getItem(localStorage.key(0) ?? "")).toBe(saved);
});

test("finds a participant without a name by a login on the course page", async () => {
  const { page, session } = setup();
  page.html = tab("1", "7").replace("Тестов А.", () => user.login);
  const view = session("1", nameless);
  expect(await view.deadlines?.load()).toHaveLength(1);
  expect(await view.variant?.load(undefined, problems)).toEqual(["7"]);
});

test("does not take an empty student cell for a participant with a blank name", async () => {
  const { page, session } = setup();
  page.html = tab("1", "7").replace("Тестов А.", "");
  const view = session("1", { ...user, displayName: "" });
  expect(await view.deadlines?.load()).toEqual([]);
  expect(view.publication?.snapshot()?.deadline).toMatchObject({ kind: "unknown" });
});

test("does not clear a cache that is already empty", async () => {
  const removeItem = vi.fn();
  const { page, session } = setup({ getItem: () => null, setItem: vi.fn(), removeItem });
  page.html = tab("1", "7").replace("Тестов", "Другой");
  await session("1").deadlines?.load();
  expect(removeItem).not.toHaveBeenCalled();
});
