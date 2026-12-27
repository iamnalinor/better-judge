import type { ContestRef, Language, LanguageId } from "@better-judge/contract";

import { displayLanguageName } from "../parts/format.ts";
import { readWorkspaceItem, workspaceKey } from "./workspace-storage.ts";

export const buildCompileSettingsKey = (
  ref: ContestRef,
  langId: LanguageId,
  userId: string,
): string => workspaceKey("local-compile", ref, langId, userId);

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
      localStorage.removeItem(storageKey);
      return;
    }
    localStorage.setItem(storageKey, manualOverride);
  } catch {
    // Ignore storage quota or privacy-mode errors so local runs remain usable.
  }
};

const LANGUAGE_LABELS = new Map([
  ["c", "C"],
  ["clang", "C"],
  ["gcc", "C"],
  ["c++", "C++"],
  ["clang++", "C++"],
  ["cpp", "C++"],
  ["g++", "C++"],
  ["fpc", "Pascal"],
  ["pas", "Pascal"],
  ["go", "Go"],
  ["java", "Java"],
  ["javac", "Java"],
  ["mcs", "C#"],
  ["py", "Python"],
  ["py3", "Python 3"],
  ["pypy", "PyPy"],
  ["pypy3", "PyPy 3"],
  ["python", "Python"],
  ["python3", "Python 3"],
  ["rustc", "Rust"],
]);

/** Splits a compiler language into a clean primary label and optional compiler version detail. */
export const formatLangDisplay = (
  language: Pick<Language, "name" | "shortName" | "toolchain">,
): { readonly label: string; readonly detail?: string } => {
  const short = language.shortName.trim();
  const full = displayLanguageName(language).trim();
  if (full.length === 0 || full.toLowerCase() === short.toLowerCase()) {
    const label = LANGUAGE_LABELS.get(short.toLowerCase()) ?? short;
    const version = language.toolchain?.version;
    return version === undefined ? { label } : { label, detail: version };
  }
  const openIdx = full.indexOf("(");
  if (openIdx > 0 && full.endsWith(")")) {
    const label = full.slice(0, openIdx).trim();
    const detail = full.slice(openIdx + 1, -1).trim();
    if (label.length > 0 && detail.length > 0) {
      return { label, detail };
    }
  }
  return { label: full };
};

/** Returns true when the local runner accepts compiler flags for this language. */
export const hasLocalCompileFlags = (language: Language): boolean => {
  const family = language.toolchain?.family;
  return family === "c" || family === "cpp";
};
