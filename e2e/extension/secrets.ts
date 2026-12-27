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
