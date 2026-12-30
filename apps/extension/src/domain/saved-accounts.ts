import { ACCOUNT_KEY_PREFIX, APP_PREFIX } from "./app-keys.ts";
import { hostPattern, isJudgeServer } from "./judge-address.ts";

const FULL_PREFIX = APP_PREFIX + ACCOUNT_KEY_PREFIX;

type AccountStorage = {
  readonly storage: {
    readonly local: {
      readonly get: (key: null | string) => Promise<Readonly<Record<string, unknown>>>;
      readonly remove: (keys: string | string[]) => Promise<void>;
    };
  };
};

const patternOfKey = (key: string): string | undefined => {
  try {
    const parsed: unknown = JSON.parse(key.slice(FULL_PREFIX.length));
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === "string" &&
      typeof parsed[1] === "string"
    ) {
      const url = URL.parse(parsed[0]);
      if (url !== null && isJudgeServer(url)) {
        return hostPattern({ origin: url.origin });
      }
    }
  } catch {
    // Malformed key: drop it when pruning revoked origins.
  }
  return undefined;
};

/** Removes saved eJudge sessions for servers that the extension no longer has access to. */
export const forgetSavedAccounts = async (
  { storage }: AccountStorage,
  isAllowed: (pattern: string) => Promise<boolean>,
): Promise<void> => {
  const all = await storage.local.get(null);
  const accountKeys = Object.keys(all).filter((key) => key.startsWith(FULL_PREFIX));
  const checks = await Promise.allSettled(
    accountKeys.map(async (key) => {
      const pattern = patternOfKey(key);
      if (pattern === undefined || typeof all[key] === "string") {
        return key;
      }
      return (await isAllowed(pattern)) ? undefined : key;
    }),
  );
  const removable = checks.flatMap((result) =>
    result.status === "fulfilled" && result.value !== undefined ? result.value : [],
  );
  if (removable.length > 0) {
    await storage.local.remove(removable);
  }
};
