import { afterEach, expect, test, vi } from "vitest";

import { type ActiveTabApi, findActivePage } from "../src/popup/active-contest.ts";

type Injections = Awaited<ReturnType<ActiveTabApi["scripting"]["executeScript"]>>;

const find = async (injections: Promise<Injections>) =>
  await findActivePage({
    scripting: { executeScript: async () => await injections },
    tabs: { query: vi.fn().mockResolvedValue([{ id: 1, status: "complete" }]) },
  });
const refused = async (): Promise<Injections> => {
  await Promise.resolve();
  throw new Error("Cannot access contents of the page");
};

test("tells a page that is not eJudge from one closed to extensions", async () => {
  await expect(find(Promise.resolve([{ result: null }]))).resolves.toEqual({ kind: "unknown" });
  // Firefox answers so on `about:` pages, Chrome refuses.
  await expect(find(Promise.resolve([null]))).resolves.toEqual({ kind: "system" });
  await expect(find(refused())).rejects.toThrow("Cannot access contents of the page");
});

afterEach(() => {
  vi.useRealTimers();
});

const loadingTab = { id: 1, url: "https://judge.example/", status: "loading" };
const watchTab = (next: typeof loadingTab) => {
  vi.useFakeTimers();
  const query = vi.fn().mockResolvedValueOnce([loadingTab]).mockResolvedValue([next]);
  const executeScript = vi.fn().mockResolvedValue([{ result: null }]);
  const page = findActivePage({ tabs: { query }, scripting: { executeScript } });
  return { page, executeScript, query };
};

test("waits for the same tab to finish loading before detecting a page", async () => {
  const { page, executeScript } = watchTab({ ...loadingTab, status: "complete" });
  await vi.advanceTimersByTimeAsync(0);
  expect(executeScript).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(3000);
  await expect(page).resolves.toMatchObject({ kind: "unknown" });
  expect(executeScript).toHaveBeenCalledTimes(1);
});

test("stops waiting after three seconds", async () => {
  const { page, executeScript, query } = watchTab(loadingTab);
  await vi.advanceTimersByTimeAsync(3000);
  await expect(page).resolves.toEqual({ kind: "loading" });
  expect(query.mock.calls.length).toBeGreaterThan(1);
  expect(executeScript).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

test("limits the wait even if a tab status check stalls", async () => {
  const { page, executeScript, query } = watchTab(loadingTab);
  const stalled = Promise.withResolvers<(typeof loadingTab)[]>();
  query.mockReturnValueOnce(stalled.promise);
  await vi.advanceTimersByTimeAsync(3000);
  const outcome = await Promise.race([page, Promise.resolve("still waiting")]);
  stalled.resolve([{ ...loadingTab, status: "complete" }]);
  await page;
  expect(outcome).toEqual({ kind: "loading" });
  expect(executeScript).not.toHaveBeenCalled();
});

test("stops waiting at once when the popup check is cancelled", async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const query = vi
    .fn()
    .mockResolvedValueOnce([loadingTab])
    .mockReturnValue(Promise.withResolvers<never>().promise);
  const page = findActivePage(
    { tabs: { query }, scripting: { executeScript: vi.fn() } },
    controller.signal,
  );
  await vi.advanceTimersByTimeAsync(250);
  controller.abort(new Error("popup closed"));
  await expect(page).rejects.toThrow("popup closed");
  expect(query).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

test("keeps password and token parameters out of the suggested address", async () => {
  const url =
    "https://judge.example/page?oldpasswd=a&newpasswd1=b&new_passwd2=c&passwd1=d&api_token=e&hsechatSessionToken=f&user_password=g&contest_id=7";
  const page = await findActivePage({
    scripting: { executeScript: vi.fn().mockResolvedValue([{ result: null }]) },
    tabs: { query: vi.fn().mockResolvedValue([{ id: 1, url }]) },
  });
  expect(page).toEqual({ kind: "unknown", url: "https://judge.example/page?contest_id=7" });
});

test("aborts even when the first tabs.query call stalls", async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const page = findActivePage(
    {
      scripting: { executeScript: vi.fn() },
      tabs: { query: vi.fn().mockReturnValue(new Promise(() => undefined)) },
    },
    controller.signal,
  );
  controller.abort(new Error("popup closed"));
  await expect(page).rejects.toThrow("popup closed");
  expect(vi.getTimerCount()).toBe(0);
});

test.each([{ id: 2 }, { url: "chrome://settings/" }])(
  "does not inject after switching tabs or redirecting to a restricted page (%j)",
  async (change) => {
    const { page, executeScript } = watchTab({ ...loadingTab, status: "complete", ...change });
    await vi.advanceTimersByTimeAsync(3000);
    await expect(page).resolves.toEqual({ kind: "system" });
    expect(executeScript).not.toHaveBeenCalled();
  },
);

test.each([
  "about:blank",
  "chrome://settings",
  "https://chromewebstore.google.com/detail/x",
  "https://addons.mozilla.org/en-US/firefox",
  "https://example.org/a.pdf#page=1",
])("does not inject on %s", async (url) => {
  const executeScript = vi.fn();
  expect(
    await findActivePage({
      scripting: { executeScript },
      tabs: { query: vi.fn().mockResolvedValue([{ id: 1, url }]) },
    }),
  ).toEqual({ kind: "system" });
  expect(executeScript).not.toHaveBeenCalled();
});

test.each(["Cannot access a chrome:// URL", "The extensions gallery cannot be scripted."])(
  "recognizes a browser restriction even when the URL is hidden: %s",
  async (reason) => {
    const failure = Promise.reject(new Error(reason));
    await expect(find(failure)).resolves.toEqual({ kind: "system" });
  },
);
test("passes the document id and reports actual detection errors", async () => {
  const result = { kind: "contest", token: "doc", name: "Graphs", search: "?contest=7" };
  await expect(find(Promise.resolve([{ documentId: "first", result }]))).resolves.toMatchObject({
    documentId: "first",
  });
  const failure = Promise.resolve([{ error: new Error("busy") }]);
  await expect(find(failure)).rejects.toThrow("busy");
});
