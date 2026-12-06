/**
Everything a thrown value could reveal: class, message, stack, enumerable fields and the whole
cause chain, as one text a test can search for a secret.
*/
export const collectErrorText = (error: unknown): string => {
  const parts: string[] = [];
  const seen = new Set<object>();
  const visit = (value: unknown, depth: number): void => {
    if (typeof value !== "object" || value === null || seen.has(value) || depth > 5) {
      return;
    }
    seen.add(value);
    if (value instanceof Error) {
      parts.push(value.name, value.message, value.stack ?? "");
      visit(value.cause, depth + 1);
    }
    try {
      parts.push(JSON.stringify(value));
    } catch {
      // A value that cannot be serialized still exposes its fields through the walk below.
    }
    for (const [key, entry] of Object.entries(value)) {
      parts.push(key);
      if (typeof entry === "string") {
        parts.push(entry);
      }
      visit(entry, depth + 1);
    }
  };
  visit(error, 0);
  return parts.join("\n");
};
