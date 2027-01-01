import type { Locale } from "@better-judge/contract";

const russian = new Set([
  "ru",
  "uk",
  "be",
  "kk",
  "uz",
  "ky",
  "tg",
  "hy",
  "az",
  "ka",
  "tk",
  "tt",
  "ba",
  "sah",
]);

export const isLocale = (value: unknown): value is Locale => value === "ru" || value === "en";

/** The first preference has priority, including when a browser lists both supported languages. */
export const detectLocale = (languages: readonly string[]): Locale => {
  const [preferred] = languages;
  if (preferred === undefined || preferred === "") {
    return "en";
  }
  try {
    return russian.has(new Intl.Locale(preferred).language) ? "ru" : "en";
  } catch {
    return "en";
  }
};
