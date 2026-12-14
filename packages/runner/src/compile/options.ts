import type { AppliedCompileOptions, LocalCompileOptions, Toolchain } from "@better-judge/contract";

import { compileProfile, legacyStandardFlags } from "./profile.ts";

const LEGACY_STANDARDS = {
  c: new Set(["c89", "gnu89", "c90", "gnu90", "iso9899:1990"]),
  cpp: new Set(["c++98", "gnu++98", "c++03", "gnu++03"]),
};
const C_STANDARDS = new Set([
  ...LEGACY_STANDARDS.c,
  "c99",
  "c11",
  "c17",
  "c23",
  "gnu99",
  "gnu11",
  "gnu17",
  "gnu23",
]);
const CPP_STANDARDS = new Set([
  ...LEGACY_STANDARDS.cpp,
  "c++11",
  "c++14",
  "c++17",
  "c++20",
  "c++23",
  "gnu++11",
  "gnu++14",
  "gnu++17",
  "gnu++20",
  "gnu++23",
]);
const DEFINE_NAME = /^-D[A-Za-z_]\w*$/u;
const DEFINE_VALUE = /^[^\s'"`\\$;|&<>()]*$/u;

function isDefineFlag(token: string): boolean {
  const eq = token.indexOf("=");
  return eq === -1
    ? DEFINE_NAME.test(token)
    : DEFINE_NAME.test(token.slice(0, eq)) && DEFINE_VALUE.test(token.slice(eq + 1));
}
const WARNINGS = new Set([
  "-Wall",
  "-Wextra",
  "-Werror",
  "-Wformat-security",
  "-Wignored-qualifiers",
  "-Wfloat-equal",
  "-Wpointer-arith",
  "-Wtype-limits",
  "-Wempty-body",
  "-Wstrict-prototypes",
  "-Wswitch-default",
  "-Wmissing-field-initializers",
  "-Wno-pointer-sign",
  "-Wno-unused-result",
]);

export type CompilePlan = ReturnType<typeof compileProfile> & {
  readonly linkMath?: true;
  readonly options?: AppliedCompileOptions;
};

function isSupportedStandard(token: string, family: "c" | "cpp"): boolean {
  const standards = family === "c" ? C_STANDARDS : CPP_STANDARDS;
  return token.startsWith("-std=") && standards.has(token.slice(5));
}

function flagsForStandard(
  profile: ReturnType<typeof compileProfile> & { family: "c" | "cpp" },
  standard: string | undefined,
): string[] {
  if (standard === undefined) {
    return profile.flags;
  }
  return LEGACY_STANDARDS[profile.family].has(standard.slice(5))
    ? legacyStandardFlags(profile.family, standard)
    : [standard];
}

function addGcc443WarningCompatibility(
  { family, kind, version }: Toolchain,
  source: AppliedCompileOptions["source"],
  flags: string[],
): void {
  if (
    source === "published" &&
    family === "c" &&
    version === "4.4.3" &&
    flags.includes("-std=gnu99") &&
    flags.includes("-Wall") &&
    kind.toLowerCase() === "gcc"
  ) {
    // GCC added this -Wall diagnostic in 4.6.
    flags.push("-Wno-unused-but-set-variable");
  }
}

function nativeOptions(
  profile: ReturnType<typeof compileProfile> & { family: "c" | "cpp" },
  options: Pick<AppliedCompileOptions, "source" | "text">,
  toolchain: Toolchain,
): CompilePlan {
  const compileFlags: string[] = [];
  const unsupported: string[] = [];
  let standard: string | undefined;
  let isLinkMath = false;
  const tokens = options.text.match(/\S+/gu) ?? [];
  for (const token of tokens) {
    if (isSupportedStandard(token, profile.family)) {
      standard = token;
    } else if (/^-lm$/u.test(token)) {
      isLinkMath = true;
    } else if (WARNINGS.has(token) || /^-O[0-3sz]$/u.test(token) || isDefineFlag(token)) {
      compileFlags.push(token);
    } else {
      unsupported.push(token);
    }
  }
  const flags = [...flagsForStandard(profile, standard), ...compileFlags];
  addGcc443WarningCompatibility(toolchain, options.source, flags);
  return {
    ...profile,
    flags,
    ...(isLinkMath && { linkMath: true }),
    options: { ...options, unsupported },
  };
}

export function resolveCompileOptions(
  toolchain: Toolchain,
  options?: LocalCompileOptions,
): CompilePlan {
  const profile = compileProfile(toolchain);
  const text = options?.manual ?? options?.published;
  if (text === undefined) {
    return profile;
  }
  const source = options?.manual === undefined ? "published" : "manual";
  return profile.family === "python"
    ? { ...profile, options: { source, text, unsupported: text.match(/\S+/gu) ?? [] } }
    : nativeOptions({ ...profile, family: profile.family }, { source, text }, toolchain);
}
