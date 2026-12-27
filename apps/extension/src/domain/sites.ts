export const webPatterns = (origins: readonly string[]): string[] =>
  [...new Set(origins.filter((origin) => /^(?:https?|\*):\/\//u.test(origin)))].toSorted((a, b) =>
    a.localeCompare(b),
  );

export const siteName = (pattern: string): string =>
  pattern.replace(/\/\*$/u, "").replace(/^https:\/\//u, "");
