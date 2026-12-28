import { expect, it, vi } from "vitest";

import { hasQuestionOwner } from "../src/background/question-owner.ts";

it("keeps a live tab registered across worker restarts until release or tab closure", async () => {
  const values = new Map<string, unknown>();
  const session = {
    get: () => Promise.resolve(Object.fromEntries(values)),
    set: (items: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(items)) {
        values.set(key, value);
      }
      return Promise.resolve();
    },
    remove: (key: string) => {
      values.delete(key);
      return Promise.resolve();
    },
  };
  const query = vi.fn().mockResolvedValue([{ id: 1 }, { id: 2 }]);
  const hasOwner = async (id: number, operation: "check" | "claim" | "release") =>
    await hasQuestionOwner(
      { storage: { session }, tabs: { query, sendMessage: vi.fn() } },
      { attempt: "one", operation },
      id,
    );
  expect(await hasOwner(1, "claim")).toBe(true);
  expect(await hasOwner(2, "release")).toBe(false);
  expect(await hasOwner(2, "check")).toBe(true);
  query.mockRejectedValueOnce(new Error("denied"));
  await expect(hasOwner(2, "check")).rejects.toThrow("denied");
  query.mockResolvedValue([{ id: 2 }]);
  expect(await hasOwner(2, "check")).toBe(false);
  expect(await hasOwner(1, "release")).toBe(true);
  expect(values.size).toBe(0);
});
