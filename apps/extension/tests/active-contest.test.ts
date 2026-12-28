import { expect, test, vi } from "vitest";

import { type ActiveTabApi, findActivePage } from "../src/popup/active-contest.ts";

type Injections = Awaited<ReturnType<ActiveTabApi["scripting"]["executeScript"]>>;

const find = async (injections: Promise<Injections>, status = "complete") =>
  await findActivePage({
    scripting: { executeScript: async () => await injections },
    tabs: { query: vi.fn().mockResolvedValue([{ id: 1, status }]) },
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

test("asks to wait when the page was still loading at the click", async () => {
  await expect(find(Promise.resolve([]), "loading")).resolves.toEqual({ kind: "loading" });
});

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
