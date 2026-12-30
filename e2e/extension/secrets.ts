import { expect } from "@playwright/test";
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

const APP_ACCOUNT_PREFIX = "app:bj:account:";
const byte = z.int().min(0).max(255);
const encryptedAccount = z.strictObject({
  iv: z.array(byte).length(12),
  data: z.array(byte).min(17),
});
const isAccount = (key: string, value: unknown): boolean => {
  try {
    const [origin, entryPath] = z
      .tuple([z.url(), z.string().min(1)])
      .parse(JSON.parse(key.slice(APP_ACCOUNT_PREFIX.length)));
    return (
      new URL(origin).origin === origin &&
      /\/new-client(?:\.cgi)?$/u.test(entryPath) &&
      key === APP_ACCOUNT_PREFIX + JSON.stringify([origin, entryPath]) &&
      encryptedAccount.safeParse(value).success
    );
  } catch {
    return false;
  }
};

/** Fail closed on missing measurements. Passwords are forbidden everywhere; sessions only in one account key per server. */
export const hasCleanSnapshot = (data: unknown, tokens: readonly string[] = []): boolean => {
  const result = snapshot.safeParse(data);
  if (!result.success) {
    return false;
  }
  const fullText = JSON.stringify(result.data);
  const passwords = manifest.users.map(({ password }) => password);
  return (
    passwords.every((password) => !fullText.includes(password)) &&
    Object.entries(result.data.extension[0]).every(
      ([key, value]) => !key.startsWith(APP_ACCOUNT_PREFIX) || isAccount(key, value),
    ) &&
    !hasStoredSession(fullText) &&
    tokens.every((value) => !fullText.includes(value))
  );
};

/** Runs in both browsers, which pass the page window. Storage may be a Map-backed adapter. */
export const readWebStorage = (
  page: Pick<Window, "localStorage" | "location" | "sessionStorage">,
) => {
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
  return [read(page.localStorage), read(page.sessionStorage), page.location.href];
};

/** Only observe session pairs that this app actually sent back to the stand. */
export const observeSession = () => {
  const tokens = new Set<string>();
  const observe = (body: string): void => {
    const params = new URLSearchParams(body);
    const sid = params.get("SID");
    const ejsid = params.get("EJSID");
    const valid = /^[\da-f]{16}$/u;
    if (!(sid !== null && ejsid !== null && valid.test(sid) && valid.test(ejsid))) {
      return;
    }

    tokens.add(sid);
    tokens.add(ejsid);
  };
  return {
    observe,
    verifiedTokens: async (): Promise<readonly string[]> => {
      await expect.poll(() => tokens.size >= 2).toBe(true);
      const pair = [...tokens];
      // A neutral key defeats a detector that only recognizes the names SID and EJSID.
      const clean = { top: [{}, {}, "top"], frame: [{}, {}, "frame"] };
      const isDetected = (value: string) =>
        !hasCleanSnapshot({ ...clean, extension: [{ probe: value }, {}] }, pair);
      if (
        !hasCleanSnapshot({ ...clean, extension: [{}, {}] }, pair) ||
        pair.some((value) => !isDetected(value))
      ) {
        throw new Error("Missing session pair or failed leak detector control");
      }
      return pair;
    },
  };
};
