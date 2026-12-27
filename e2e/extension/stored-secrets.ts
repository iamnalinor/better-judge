/** Check quoted JSON keys, Web Storage entry pairs, nested JSON strings and URL parameters. */
export const hasStoredSession = (text: string): boolean => {
  const decoded = text.replaceAll(/%([\da-f]{2})/giu, (_match, hex: string) =>
    String.fromCodePoint(Number.parseInt(hex, 16)),
  );
  return /\bejsid\b|\bsid\b(?:\\*["'])?\s*[:=,]/iu.test(decoded);
};
