import type { LanguageFamily, Toolchain } from "@better-judge/contract";

type CompileProfile = { family: LanguageFamily; flags: string[]; approximate: boolean };

export function compileProfile(toolchain: Toolchain): CompileProfile {
  const { family, kind, version } = toolchain;
  const compiler = kind.toLowerCase();
  if (family === "python") {
    return {
      family,
      flags: [],
      approximate: !(
        ["python", "cpython", "python3"].includes(compiler) && /^3\.12(?:\.|$)/u.test(version ?? "")
      ),
    };
  }
  if (version === "4.4.3" && ["gcc", "g++"].includes(compiler)) {
    return {
      family,
      flags:
        family === "cpp"
          ? ["-std=gnu++98", "-Werror=c++11-extensions", "-Wno-c++11-long-long"]
          : ["-std=gnu89", "-Werror=c99-extensions"],
      approximate: false,
    };
  }
  const flags = [family === "cpp" ? "-std=gnu++17" : "-std=gnu17"];
  return {
    family,
    flags,
    approximate: !(["gcc", "g++"].includes(compiler) && /^1[1-4](?:\.|$)/u.test(version ?? "")),
  };
}
