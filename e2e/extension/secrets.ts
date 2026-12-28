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
const FRAME_ACCOUNT_PREFIX = "bj:account:";
const nonEmpty = z.string().min(1);
const sessionHex = z.string().regex(/^[\da-f]{16}$/u);

const storedAccount = z.strictObject({
  pair: z.strictObject({ SID: sessionHex, EJSID: sessionHex }),
  user: z.strictObject({ id: nonEmpty, login: nonEmpty, displayName: nonEmpty }),
  instance: z.strictObject({ origin: nonEmpty, entryPath: nonEmpty }),
});

const parseAllowedAccount = (key: string, value: unknown): string | undefined => {
  if (typeof value !== "string") {
    return undefined;
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(value);
  } catch {
    return undefined;
  }
  const account = storedAccount.safeParse(parsedJson);
  if (!account.success) {
    return undefined;
  }
  const { entryPath, origin } = account.data.instance;
  const expectedKey = `${APP_ACCOUNT_PREFIX}${JSON.stringify([origin, entryPath])}`;
  return key === expectedKey ? origin : undefined;
};

const stripFrameMirrors = (
  frameLocal: Readonly<Record<string, unknown>>,
  allowedMirrors: ReadonlyMap<string, string>,
): Record<string, unknown> => {
  const keptFrame: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(frameLocal)) {
    if (!key.startsWith(FRAME_ACCOUNT_PREFIX) || allowedMirrors.get(key) !== value) {
      keptFrame[key] = value;
    }
  }
  return keptFrame;
};

const stripAllowedAccounts = (
  local: Readonly<Record<string, unknown>>,
  frameLocal: Readonly<Record<string, unknown>> | undefined,
): null | {
  readonly local: Record<string, unknown>;
  readonly frameLocal: Record<string, unknown> | undefined;
} => {
  const seenServers = new Set<string>();
  const keptLocal: Record<string, unknown> = {};
  const allowedMirrors = new Map<string, string>();
  for (const [key, value] of Object.entries(local)) {
    if (!key.startsWith(APP_ACCOUNT_PREFIX)) {
      keptLocal[key] = value;
      continue;
    }
    const origin = parseAllowedAccount(key, value);
    if (typeof value !== "string" || origin === undefined || seenServers.has(origin)) {
      return null;
    }
    seenServers.add(origin);
    allowedMirrors.set(key.slice("app:".length), value);
  }
  return {
    local: keptLocal,
    frameLocal:
      frameLocal === undefined ? undefined : stripFrameMirrors(frameLocal, allowedMirrors),
  };
};

/** Fail closed on missing measurements. Passwords are forbidden everywhere; sessions only in one account key per server. */
export const hasCleanSnapshot = (data: unknown, tokens: readonly string[] = []): boolean => {
  const result = snapshot.safeParse(data);
  if (!result.success) {
    return false;
  }
  const fullText = JSON.stringify(result.data);
  const passwords = manifest.users.map(({ password }) => password);
  if (passwords.some((password) => fullText.includes(password))) {
    return false;
  }
  const stripped = stripAllowedAccounts(result.data.extension[0], result.data.frame?.[0]);
  if (stripped === null) {
    return false;
  }
  const rest = {
    extension: [stripped.local, result.data.extension[1]],
    top: result.data.top,
    frame:
      result.data.frame === null
        ? null
        : [stripped.frameLocal, result.data.frame[1], result.data.frame[2]],
  };
  const restText = JSON.stringify(rest);
  return !hasStoredSession(restText) && tokens.every((value) => !restText.includes(value));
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
