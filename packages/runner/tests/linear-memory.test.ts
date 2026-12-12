import { describe, expect, it } from "vitest";

import { linearMemory } from "../src/compile/linear-memory.ts";

const KIB = 1024;
const MIB = 1024 * KIB;
const PAGE = 64 * KIB;

describe("linear memory layout", () => {
  it.each([
    [64 * MIB, 64 * MIB, 8 * MIB],
    [16 * MIB, 16 * MIB, 8 * MIB],
    [8 * MIB, 8 * MIB, 4 * MIB],
    [MIB + 1, MIB, 512 * KIB],
    [192 * KIB, 192 * KIB, 64 * KIB],
    [128 * KIB, 128 * KIB, 64 * KIB],
    [64 * KIB, 64 * KIB, 64 * KIB],
    [2 ** 34, 2 ** 32, 8 * MIB],
  ])("%i bytes limit: cap %i, stack %i", (limit, maximum, stackBytes) => {
    expect(linearMemory(limit)).toEqual({ maximum, stackBytes });
  });

  it("reports a limit below one page as an empty cap", () => {
    expect(linearMemory(PAGE - 1)).toEqual({ maximum: 0, stackBytes: PAGE });
    expect(linearMemory(0)).toEqual({ maximum: 0, stackBytes: PAGE });
  });

  it.each([PAGE, 3 * PAGE, 5 * PAGE, 130 * PAGE, 4096 * PAGE])(
    "keeps the stack inside whole pages and at most half of a %i page cap",
    (limit) => {
      const { maximum, stackBytes } = linearMemory(limit);
      expect(maximum % PAGE).toBe(0);
      expect(stackBytes % PAGE).toBe(0);
      expect(stackBytes).toBeGreaterThanOrEqual(PAGE);
      expect(stackBytes).toBeLessThanOrEqual(8 * MIB);
      expect(stackBytes).toBeLessThanOrEqual(Math.max(PAGE, limit / 2));
    },
  );
});
