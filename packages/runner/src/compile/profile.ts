import type { LanguageFamily, Toolchain } from "@better-judge/contract";

type CompileProfile = { family: LanguageFamily; flags: string[]; approximate: boolean };

export function legacyStandardFlags(family: "c" | "cpp", standard: string): string[] {
  return family === "cpp"
    ? [standard, "-Werror=c++11-extensions", "-Wno-c++11-long-long"]
    : [standard, "-Werror=gcc-compat"];
}

function pythonProfile(compiler: string, version = ""): CompileProfile {
  const isKnownPython =
    ["python", "cpython", "python3"].includes(compiler) && /^3\.12(?:\.|$)/u.test(version);
  return { family: "python", flags: [], approximate: !isKnownPython };
}

export function compileProfile(toolchain: Toolchain): CompileProfile {
  const { family, kind, version } = toolchain;
  const compiler = kind.toLowerCase();
  if (family === "python") {
    return pythonProfile(compiler, version);
  }
  if (version === "4.4.3" && ["gcc", "g++"].includes(compiler)) {
    return {
      family,
      flags: legacyStandardFlags(family, family === "cpp" ? "-std=gnu++98" : "-std=gnu89"),
      approximate: false,
    };
  }
  const flags = [family === "cpp" ? "-std=gnu++17" : "-std=gnu17"];
  const isKnownGcc = ["gcc", "g++"].includes(compiler) && /^1[1-4](?:\.|$)/u.test(version ?? "");
  const isClang = ["clang", "clang++"].includes(compiler);
  return {
    family,
    flags,
    approximate: !(isKnownGcc || isClang),
  };
}
