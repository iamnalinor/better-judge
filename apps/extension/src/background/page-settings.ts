import type { PageSettings } from "../domain/messages.ts";
import type { SettingsStorage } from "../domain/settings-storage.ts";

import {
  type AccessMode,
  ALL_SITES_PATTERN,
  effectiveAccessMode,
  hasAllSitesAccess,
  readAllSitesOrigins,
  readStoredAccessMode,
  saveAccessMode,
  saveAllSitesOrigins,
} from "../domain/access-mode.ts";
import { readChoices, startAutoOpen } from "../domain/auto-open.ts";
import { readHiddenBanners } from "../domain/hidden-banners.ts";
import { CONTEST_SOLUTIONS, hostPattern, isJudgeServer } from "../domain/judge-address.ts";
import { hasAccess } from "./open-tabs.ts";

const BUILT_IN = hostPattern(CONTEST_SOLUTIONS);

type AccessLevelApi = {
  readonly setAccessLevel?: (options: {
    readonly accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" | "TRUSTED_CONTEXTS";
  }) => Promise<void>;
};

type PageSettingsApi = SettingsStorage & {
  readonly permissions: {
    readonly contains: (permissions: { origins: string[] }) => Promise<boolean>;
  };
};

/** Keeps storage.local restricted to trusted extension pages (Chrome MV3; Firefox enforces it by default). */
export const lockLocalStorage = async ({
  storage,
}: {
  readonly storage: { readonly local: AccessLevelApi };
}): Promise<void> => {
  await storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" });
};

/** Resets stored all-sites mode when the browser permission was revoked externally. */
export const syncAccessMode = async (api: PageSettingsApi): Promise<void> => {
  if (await hasAllSitesAccess(api)) {
    return;
  }
  const [storedMode, addedOrigins] = await Promise.all([
    readStoredAccessMode(api),
    readAllSitesOrigins(api),
  ]);
  if (storedMode !== undefined && storedMode !== "manual") {
    await saveAccessMode(api, "manual");
  }
  if (addedOrigins.length > 0) {
    await saveAllSitesOrigins(api, []);
  }
};

/** Applies the chosen global access mode after verifying the required host permission. */
export const applyAccessMode = async (
  api: PageSettingsApi,
  mode: AccessMode,
  addedOrigins?: readonly string[],
): Promise<void> => {
  if (mode !== "manual" && !(await hasAllSitesAccess(api))) {
    throw new Error(`permissions.contains(${ALL_SITES_PATTERN}): false`);
  }
  await saveAccessMode(api, mode);
  if (mode === "manual") {
    await saveAllSitesOrigins(api, []);
  } else if (addedOrigins !== undefined) {
    await saveAllSitesOrigins(api, addedOrigins);
  }
};

/** Records automatic opening on first sign-in for built-in or individually managed sites. */
export const recordFirstSignIn = async (api: PageSettingsApi, pattern: string): Promise<void> => {
  if (pattern === BUILT_IN || (await effectiveAccessMode(api)) === "manual") {
    await startAutoOpen(api, pattern);
  }
};

/** Returns only the two page-level flags for a permitted judge host; never exposes app data or sessions. */
export const readPageSettings = async (
  api: PageSettingsApi,
  url = "",
): Promise<false | PageSettings> => {
  const site = URL.parse(url);
  if (site === null || !isJudgeServer(site)) {
    return false;
  }
  const pattern = hostPattern(site);
  if (!(await hasAccess(api, pattern))) {
    return false;
  }
  const [choices, hiddenBanners, mode] = await Promise.all([
    readChoices(api),
    readHiddenBanners(api),
    effectiveAccessMode(api),
  ]);
  const explicit = new Map(choices).get(pattern);
  const isAutoOpen = explicit ?? (pattern !== BUILT_IN && mode === "auto");
  return {
    isAutoOpen,
    isBannerHidden: hiddenBanners.includes(pattern),
  };
};
