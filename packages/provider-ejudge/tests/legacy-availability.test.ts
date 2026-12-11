import { expect, it, vi } from "vitest";

import { type AvailabilityCache, beginCheck } from "../src/legacy/availability.ts";

it("evicts expired participants even if they never return", () => {
  const cache: AvailabilityCache = new Map();
  const clock = vi.spyOn(Date, "now").mockReturnValue(0);
  try {
    beginCheck(cache, "old", "finished").visible = true;
    clock.mockReturnValue(30_000);
    beginCheck(cache, "recent", "running").visible = false;
    clock.mockReturnValue(60_000);
    beginCheck(cache, "new", "running");
    expect([...cache.keys()]).toEqual(["recent", "new"]);
  } finally {
    clock.mockRestore();
  }
});
