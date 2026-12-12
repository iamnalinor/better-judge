import { describe, expect, it } from "vitest";

import type { AppliedCompileOptions, LocalCompileOptions } from "@better-judge/contract";

import { resolveCompileOptions } from "../src/compile/options.ts";
import { PUBLISHED } from "./support/published-options.ts";

const legacyC = { family: "c", kind: "gcc", version: "4.4.3" } as const;
const legacyCpp = { family: "cpp", kind: "g++", version: "4.4.3" } as const;
const whitespace = " ".repeat(3);

describe("resolveCompileOptions", () => {
  it.each<[string, LocalCompileOptions | undefined, AppliedCompileOptions | undefined]>([
    ["omitted", undefined, undefined],
    ["empty object", {}, undefined],
    ["empty published", { published: "" }, { source: "published", text: "", unsupported: [] }],
    ["empty manual", { manual: "" }, { source: "manual", text: "", unsupported: [] }],
    [
      "empty manual over published",
      { published: "-std=gnu99 -lm", manual: "" },
      { source: "manual", text: "", unsupported: [] },
    ],
    [
      "whitespace in published",
      { published: whitespace },
      { source: "published", text: whitespace, unsupported: [] },
    ],
    [
      "whitespace in manual over published",
      { published: "-std=gnu99 -lm", manual: whitespace },
      { source: "manual", text: whitespace, unsupported: [] },
    ],
  ])("keeps the profile for %s options", (_name, options, applied) => {
    expect(resolveCompileOptions(legacyC, options)).toEqual({
      family: "c",
      flags: ["-std=gnu89", "-Werror=gcc-compat"],
      approximate: false,
      ...(applied !== undefined && { options: applied }),
    });
  });

  it.each(["c89", "gnu89", "c90", "gnu90", "iso9899:1990"])(
    "keeps the GCC 4.4.3 C guard for %s",
    (standard) => {
      const flag = `-std=${standard}`;
      const plan = resolveCompileOptions(legacyC, { published: `${flag} -O1` });

      expect(plan.flags).toEqual([flag, "-Werror=gcc-compat", "-O1"]);
      expect(plan.options?.unsupported).toEqual([]);
    },
  );

  it.each(["c++98", "gnu++98", "c++03", "gnu++03"])(
    "keeps the GCC 4.4.3 C++ guards for %s",
    (standard) => {
      const flag = `-std=${standard}`;
      const plan = resolveCompileOptions(legacyCpp, { published: flag });

      expect(plan.flags).toEqual([flag, "-Werror=c++11-extensions", "-Wno-c++11-long-long"]);
      expect(plan.options?.unsupported).toEqual([]);
    },
  );

  it.each([
    [legacyC, "-std=gnu89", ["-std=gnu89", "-Werror=gcc-compat"]],
    [
      legacyCpp,
      "-std=gnu++98",
      ["-std=gnu++98", "-Werror=c++11-extensions", "-Wno-c++11-long-long"],
    ],
  ] as const)(
    "applies legacy guards to an explicit standard on GCC 12",
    (toolchain, standard, flags) => {
      const plan = resolveCompileOptions(
        { ...toolchain, version: "12.2.0" },
        { published: standard },
      );

      expect(plan.flags).toEqual(flags);
      expect(plan.options?.unsupported).toEqual([]);
    },
  );

  it.each([
    ["-std=gnu99", legacyC],
    ["-std=gnu++11", legacyCpp],
  ] as const)("drops the legacy guards for %s", (standard, toolchain) => {
    expect(resolveCompileOptions(toolchain, { published: standard }).flags).toEqual([standard]);
  });

  it.each([
    [legacyC, "-std=gnu++98", ["-std=gnu89", "-Werror=gcc-compat"]],
    [legacyCpp, "-std=gnu89", ["-std=gnu++98", "-Werror=c++11-extensions", "-Wno-c++11-long-long"]],
  ] as const)("reports a foreign standard for $family", (toolchain, standard, flags) => {
    const plan = resolveCompileOptions(toolchain, { published: standard });

    expect(plan.flags).toEqual(flags);
    expect(plan.options?.unsupported).toEqual([standard]);
  });

  it.each([
    ["-std=gnu89 -std=gnu99", ["-std=gnu99"]],
    ["-std=gnu99 -std=gnu89", ["-std=gnu89", "-Werror=gcc-compat"]],
  ] as const)("uses the last supported standard in %s", (published, flags) => {
    const plan = resolveCompileOptions(legacyC, { published });

    expect(plan.flags).toEqual(flags);
    expect(plan.options?.unsupported).toEqual([]);
  });

  it("applies -lm only at link time", () => {
    expect(resolveCompileOptions(legacyC, { published: "-lm" })).toEqual({
      family: "c",
      flags: ["-std=gnu89", "-Werror=gcc-compat"],
      approximate: false,
      linkMath: true,
      options: { source: "published", text: "-lm", unsupported: [] },
    });
  });

  it.each([
    ["published GNU99", { published: PUBLISHED }, true],
    ["last standard is GNU99", { published: "-Wall -std=c99 -std=gnu99" }, true],
    ["manual override", { published: PUBLISHED, manual: PUBLISHED }, false],
    ["omitted -Wall", { published: "-std=gnu99 -Werror" }, false],
    ["implicit standard", { published: "-Wall" }, false],
    ["last standard is C99", { published: "-std=gnu99 -std=c99 -Wall" }, false],
  ] as const)("matches GCC 4.4.3 set-but-unused behavior for %s", (_name, options, expected) => {
    expect(
      resolveCompileOptions(legacyC, options).flags.includes("-Wno-unused-but-set-variable"),
    ).toBe(expected);
  });

  it.each([{ ...legacyC, version: "12.2.0" }, { ...legacyC, kind: "clang" }, legacyCpp])(
    "keeps set-but-unused warnings for $family $kind $version",
    (toolchain) => {
      const { flags } = resolveCompileOptions(toolchain, {
        published: "-std=gnu99 -std=gnu++98 -Wall",
      });

      expect(flags).not.toContain("-Wno-unused-but-set-variable");
    },
  );

  it("reports all Python option tokens as unsupported", () => {
    const toolchain = { family: "python", kind: "CPython", version: "3.12.7" } as const;
    const manual = " -std=gnu99\t-Wall\n-O2 -lm --other ";
    expect(resolveCompileOptions(toolchain, { manual })).toEqual({
      family: "python",
      flags: [],
      approximate: false,
      options: {
        source: "manual",
        text: manual,
        unsupported: ["-std=gnu99", "-Wall", "-O2", "-lm", "--other"],
      },
    });
  });

  it("reports the exact unsupported options from the contest", () => {
    const plan = resolveCompileOptions(legacyC, { published: PUBLISHED });

    expect(plan.flags).toContain("-Wswitch-default");
    expect(plan.options?.unsupported).toEqual([
      "-Winit-self",
      "-Wno-logical-op",
      "-Wold-style-declaration",
      "-Wold-style-definition",
      "-Wmissing-parameter-type",
      "-Wnested-externs",
    ]);
  });
});
