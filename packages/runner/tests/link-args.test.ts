import { describe, expect, it } from "vitest";

import { linearMemory } from "../src/compile/linear-memory.ts";
import { linkerArgs } from "../src/compile/link-args.ts";

const memory = linearMemory(256 * 1024 * 1024);
const compile = (family: "c" | "cpp") => ({
  kind: "compile" as const,
  source: "",
  family,
  flags: [],
  memoryBytes: 256 * 1024 * 1024,
});

describe("linker arguments", () => {
  it.each(["c", "cpp"] as const)(
    "links long double formatting for %s before the libc, as the judge's glibc prints %%Lf",
    (family) => {
      const args = linkerArgs(compile(family), memory);
      const printscan = args.indexOf("-lc-printscan-long-double");
      expect(printscan).toBeGreaterThan(-1);
      expect(printscan).toBeLessThan(args.indexOf("-lc"));
    },
  );

  it("keeps -lm after the libc and the builtins last", () => {
    const args = linkerArgs({ ...compile("c"), linkMath: true }, memory);
    expect(args.indexOf("-lm")).toBeGreaterThan(args.indexOf("-lc"));
    expect(args.at(-3)).toMatch(/libclang_rt\.builtins\.a$/u);
  });
});
