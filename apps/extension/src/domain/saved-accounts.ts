import { ACCOUNT_KEY_PREFIX, APP_PREFIX } from "./app-keys.ts";
import { hostPattern } from "./judge-address.ts";

const FULL_PREFIX = APP_PREFIX + ACCOUNT_KEY_PREFIX;

type AccountStorage = {
  readonly storage: {
    readonly local: {
      readonly get: (key: null | string) => Promise<Readonly<Record<string, unknown>>>;
      readonly remove: (keys: string | string[]) => Promise<void>;
    };
  };
};

const originOfKey = (key: string): string | undefined => {
  try {
    const parsed: unknown = JSON.parse(key.slice(FULL_PREFIX.length));
    if (Array.isArray(parsed) && typeof parsed[0] === "string") {
      const url = URL.parse(parsed[0]);
      return url?.origin;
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
  const checks = await Promise.all(
    accountKeys.map(async (key) => {
      const origin = originOfKey(key);
      const isKept =
        typeof all[key] !== "string" &&
        origin !== undefined &&
        (await isAllowed(hostPattern({ origin })));
      return isKept ? undefined : key;
    }),
  );
  const removable = checks.filter((key): key is string => key !== undefined);
  if (removable.length > 0) {
    await storage.local.remove(removable);
  }
};
