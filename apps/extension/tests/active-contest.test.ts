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
  await expect(find(refused())).resolves.toEqual({ kind: "system" });
});

test("asks to wait when the page was still loading at the click", async () => {
  await expect(find(refused(), "loading")).resolves.toEqual({ kind: "loading" });
});
