import type { ContestRef, LanguageId, LocalCompileOptions } from "@better-judge/contract";

export type CompileFlagBreakdown = {
  readonly applied: readonly string[];
  readonly skipped: readonly string[];
};

/** Builds a secret-free localStorage key scoped to (origin, contestId, languageId). */
export const buildCompileSettingsKey = (ref: ContestRef, langId: LanguageId): string =>
  `bj:local-compile:${encodeURIComponent(ref.instance.origin)}:${encodeURIComponent(ref.contestId)}:${encodeURIComponent(langId)}`;

/** Loads a custom manual override string from localStorage, or null when default/published options apply. */
export const loadCompileOverride = (storageKey: string): null | string => {
  try {
    return localStorage.getItem(storageKey);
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

/** Splits raw compiler option tokens into applied and skipped flags preserving order and duplicates. */
export const splitCompileFlags = (
  text: string,
  unsupported: readonly string[],
): CompileFlagBreakdown => {
  const remaining = new Map<string, number>();
  for (const token of unsupported) {
    remaining.set(token, (remaining.get(token) ?? 0) + 1);
  }
  const applied: string[] = [];
  const skipped: string[] = [];
  const tokens = text.match(/\S+/gu) ?? [];
  for (const token of tokens) {
    const count = remaining.get(token) ?? 0;
    if (count > 0) {
      remaining.set(token, count - 1);
      skipped.push(token);
    } else {
      applied.push(token);
    }
  }
  return { applied, skipped };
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
