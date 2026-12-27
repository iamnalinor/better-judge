import { z } from "zod";

import { manifest } from "../ejudge/stand-manifest";
import { hasStoredSession } from "./stored-secrets";

const records = z.record(z.string(), z.unknown());
const web = z.tuple([records, records, z.string().min(1)]);
const snapshot = z.object({
  extension: z.tuple([records, records]),
  top: web,
  frame: web.nullable(),
});

/** Fail closed on missing measurements. Assertions only receive a boolean. */
export const hasCleanSnapshot = (data: unknown, tokens: readonly string[] = []): boolean => {
  const result = snapshot.safeParse(data);
  if (!result.success) {
    return false;
  }
  const text = JSON.stringify(result.data);
  const credentials = [...tokens, ...manifest.users.map(({ password }) => password)];
  return !hasStoredSession(text) && credentials.every((value) => !text.includes(value));
};

/** Runs in both browsers. Storage may be a Map-backed adapter with no enumerable data properties. */
export const readWebStorage = () => {
  // eslint-disable-next-line unicorn/consistent-function-scoping -- This function is serialized into the inspected document.
  const read = (storage: Storage): Record<string, string> => {
    const entries = new Map<string, string>();
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      const value = key === null ? null : storage.getItem(key);
      if (key === null || value === null) {
        throw new Error("Incomplete storage snapshot");
      }
      entries.set(key, value);
    }
    return Object.fromEntries(entries);
  };
  return [read(globalThis.localStorage), read(globalThis.sessionStorage), globalThis.location.href];
};
