import type { ContestRef, Language, LanguageId, LocalCompileOptions } from "@better-judge/contract";

import { legacyWorkspaceKey, readWorkspaceItem, workspaceKey } from "./workspace-storage.ts";

const C_STANDARDS = new Set([
  "c89",
  "c90",
  "c99",
  "c11",
  "c17",
  "gnu89",
  "gnu90",
  "gnu99",
  "gnu11",
  "gnu17",
]);

const CPP_STANDARDS = new Set([
  "c++98",
  "c++11",
  "c++14",
  "c++17",
  "gnu++98",
  "gnu++11",
  "gnu++14",
  "gnu++17",
]);

const SUPPORTED_WARNINGS = new Set([
  "-Wall",
  "-Wextra",
  "-Werror",
  "-Wformat-security",
  "-Wignored-qualifiers",
  "-Winit-self",
  "-Wfloat-equal",
  "-Wpointer-arith",
  "-Wtype-limits",
  "-Wempty-body",
  "-Wstrict-prototypes",
  "-Wmissing-field-initializers",
  "-Wnested-externs",
  "-Wno-pointer-sign",
  "-Wno-unused-result",
]);

export const buildCompileSettingsKey = (ref: ContestRef, langId: LanguageId): string =>
  workspaceKey("local-compile", ref, langId);

/** Loads a custom manual override string from localStorage, or null when default/published options apply. */
export const loadCompileOverride = (storageKey: string): null | string => {
  try {
    return readWorkspaceItem(storageKey);
  } catch {
    return null;
  }
};

/** Persists a custom override string in localStorage, or removes it when reset to default/published. */
export const saveCompileOverride = (storageKey: string, manualOverride: null | string): void => {
  try {
    if (manualOverride === null) {
      const legacy = legacyWorkspaceKey(storageKey);
      if (legacy !== null) {
        localStorage.removeItem(legacy);
      }
      localStorage.removeItem(storageKey);
      return;
    }
    localStorage.setItem(storageKey, manualOverride);
  } catch {
    // Ignore storage quota or privacy-mode errors so local runs remain usable.
  }
};

const isSupportedNativeFlag = (token: string, family: "c" | "cpp"): boolean => {
  const standards = family === "c" ? C_STANDARDS : CPP_STANDARDS;
  return (
    (token.startsWith("-std=") && standards.has(token.slice(5))) ||
    token === "-lm" ||
    SUPPORTED_WARNINGS.has(token) ||
    /^-O[0-3sz]$/u.test(token)
  );
};

const TECHNICAL_SHORT_NAMES = new Set([
  "c",
  "clang",
  "clang++",
  "cpp",
  "fpc",
  "g++",
  "gcc",
  "go",
  "java",
  "javac",
  "mcs",
  "pas",
  "py",
  "py3",
  "pypy",
  "pypy3",
  "python",
  "python3",
  "rustc",
]);

/** Splits a compiler language into a clean primary label and optional compiler version detail. */
export const formatLangDisplay = (
  language: Pick<Language, "name" | "shortName">,
): { readonly label: string; readonly detail?: string } => {
  const short = language.shortName.trim();
  const full = language.name.trim();
  if (full === short || full.length === 0) {
    return { label: short };
  }
  const openIdx = full.indexOf("(");
  if (openIdx > 0 && full.endsWith(")")) {
    const label = full.slice(0, openIdx).trim();
    const detail = full.slice(openIdx + 1, -1).trim();
    if (label.length > 0 && detail.length > 0) {
      return { label, detail };
    }
  }
  return TECHNICAL_SHORT_NAMES.has(short.toLowerCase())
    ? { label: full }
    : { label: short, detail: full };
};

/** Returns true when the local runner accepts compiler flags for this language. */
export const hasLocalCompileFlags = (language: Language): boolean => {
  const family = language.toolchain?.family;
  return family === "c" || family === "cpp";
};

/** Returns flags from input text that the local runner will ignore for the given language. */
export const findUnsupportedLocalFlags = (text: string, language: Language): readonly string[] => {
  const tokens = text.match(/\S+/gu) ?? [];
  if (tokens.length === 0) {
    return [];
  }
  const family = language.toolchain?.family;
  if (family === "c" || family === "cpp") {
    return tokens.filter((token) => !isSupportedNativeFlag(token, family));
  }
  return family === "python" ? tokens : [];
};

export const buildRunnerCompileOptions = (
  manualOverride: null | string,
  publishedOptions: string | undefined,
): LocalCompileOptions | undefined => {
  if (manualOverride !== null) {
    return { manual: manualOverride };
  }
  return publishedOptions === undefined ? undefined : { published: publishedOptions };
};
