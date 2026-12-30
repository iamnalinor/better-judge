import type { SettingsStorage } from "./settings-storage.ts";

import { webPatterns } from "./sites.ts";

export type AccessMode = "auto" | "manual" | "offer";

export const ACCESS_MODE_KEY = "access-mode";
export const ALL_SITES_ORIGINS_KEY = "all-sites-origins";
export const ALL_SITES_PATTERN = "https://*/*";

export const DEFAULT_OPTIONAL_HOSTS = [
  "https://*/*",
  "http://localhost/*",
  "http://127.0.0.1/*",
  "http://[::1]/*",
] as const;

const ACCESS_MODES = new Set<string>(["auto", "manual", "offer"]);

export const isAccessMode = (value: unknown): value is AccessMode =>
  typeof value === "string" && ACCESS_MODES.has(value);

export const optionalHostOrigins = (manifest: {
  readonly optional_host_permissions?: readonly string[] | undefined;
}): string[] => {
  const listed = webPatterns(manifest.optional_host_permissions ?? []);
  return listed.length > 0 ? listed : [...DEFAULT_OPTIONAL_HOSTS];
};

export const readStoredAccessMode = async ({
  storage,
}: SettingsStorage): Promise<AccessMode | undefined> => {
  const items = await storage.local.get(ACCESS_MODE_KEY);
  const stored = items[ACCESS_MODE_KEY];
  return isAccessMode(stored) ? stored : undefined;
};

export const readAccessMode = async (api: SettingsStorage): Promise<AccessMode> =>
  (await readStoredAccessMode(api)) ?? "manual";

export const readAllSitesOrigins = async ({ storage }: SettingsStorage): Promise<string[]> => {
  const items = await storage.local.get(ALL_SITES_ORIGINS_KEY);
  const stored = items[ALL_SITES_ORIGINS_KEY];
  return Array.isArray(stored) ? webPatterns(stored.map(String)) : [];
};

export const saveAllSitesOrigins = async (
  { storage }: SettingsStorage,
  origins: readonly string[],
): Promise<void> => {
  await storage.local.set({ [ALL_SITES_ORIGINS_KEY]: webPatterns(origins) });
};

/** Writes the global mode and its companion origins together so they cannot diverge on failure. */
export const saveAccessModeState = async (
  { storage }: SettingsStorage,
  { mode, origins }: { readonly mode: AccessMode; readonly origins?: readonly string[] },
): Promise<void> => {
  await storage.local.set({
    [ACCESS_MODE_KEY]: mode,
    ...(origins !== undefined && { [ALL_SITES_ORIGINS_KEY]: webPatterns(origins) }),
  });
};

type PermissionsContainsApi = {
  readonly permissions: {
    readonly contains: (permissions: { origins: string[] }) => Promise<boolean>;
  };
};

export const hasAllSitesAccess = async ({
  permissions,
}: PermissionsContainsApi): Promise<boolean> =>
  await permissions.contains({ origins: [ALL_SITES_PATTERN] });

export const effectiveAccessMode = async (
  api: PermissionsContainsApi & SettingsStorage,
): Promise<AccessMode> => {
  const mode = await readAccessMode(api);
  if (mode === "manual") {
    return "manual";
  }
  return (await hasAllSitesAccess(api)) ? mode : "manual";
};
