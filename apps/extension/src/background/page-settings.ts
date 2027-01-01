import type { PageSettings, ParsedMessage } from "../domain/messages.ts";
import type { SettingsStorage } from "../domain/settings-storage.ts";

import {
  type AccessMode,
  ALL_SITES_PATTERN,
  effectiveAccessMode,
  hasAllSitesAccess,
  readAllSitesOrigins,
  readStoredAccessMode,
  saveAccessModeState,
  saveAllSitesOrigins,
} from "../domain/access-mode.ts";
import { isAutoOpenEnabled, readChoices, setAutoOpen, startAutoOpen } from "../domain/auto-open.ts";
import { readHiddenBanners, setBannerHidden } from "../domain/hidden-banners.ts";
import { hostPattern, isJudgeServer } from "../domain/judge-address.ts";
import { LANGUAGE_KEY, readLocale } from "../domain/locale.ts";
import { webPatterns } from "../domain/sites.ts";
import { hasAccess, notifyBannerSetting, type OpenTabsApi, updateOpenTabs } from "./open-tabs.ts";
import { type RegistrationApi, syncPageScript } from "./page-scripts.ts";

type AccessLevelApi = {
  readonly setAccessLevel?: (options: {
    readonly accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" | "TRUSTED_CONTEXTS";
  }) => Promise<void>;
};

type PageSettingsApi = SettingsStorage & {
  readonly permissions: {
    readonly remove: (permissions: { origins: string[] }) => Promise<boolean>;
    readonly contains: (permissions: { origins: string[] }) => Promise<boolean>;
  };
};

/** Additional protection where supported. Account encryption does not depend on this API. */
export const lockLocalStorage = async ({
  storage,
}: {
  readonly storage: { readonly local: AccessLevelApi };
}): Promise<void> => {
  await storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" });
};

const grantedOrigins = async (api: PageSettingsApi, origins: readonly string[]) => {
  const grants = await Promise.all(
    origins.map(async (pattern) => ((await hasAccess(api, pattern)) ? [pattern] : [])),
  );
  return grants.flat();
};

export const syncKnownOrigins = async (
  api: {
    readonly permissions: { readonly getAll: () => Promise<{ origins?: string[] | undefined }> };
  },
  known: Set<string>,
): Promise<void> => {
  const { origins = [] } = await api.permissions.getAll();
  known.clear();
  for (const origin of origins) {
    known.add(origin);
  }
};

export const openWelcomeOnInstall = (
  api: {
    readonly runtime: { readonly getURL: (path: string) => string };
    readonly tabs: { readonly create?: (options: { readonly url: string }) => Promise<unknown> };
  },
  details: undefined | { readonly reason?: string },
  unattended: (operation: Promise<void>) => Promise<void>,
): void => {
  if (details?.reason !== "install" || api.tabs.create === undefined) {
    return;
  }
  void unattended(
    (async () => {
      await api.tabs.create?.({ url: api.runtime.getURL("/welcome.html") });
    })(),
  );
};

export const doesGrantCover = (origins: readonly string[] | undefined, pattern: string): boolean =>
  origins !== undefined &&
  (origins.includes(pattern) ||
    origins.includes("<all_urls>") ||
    (pattern.startsWith("https://") && origins.includes("https://*/*")));

/** Records optional origins co-granted with broad access before script registration runs. */
export const recordBroadGrant = async (
  api: SettingsStorage,
  addedOrigins: readonly string[],
  knownOrigins: ReadonlySet<string>,
): Promise<void> => {
  if (!addedOrigins.includes(ALL_SITES_PATTERN)) {
    return;
  }
  const previous = await readAllSitesOrigins(api);
  const newlyAdded = addedOrigins.filter((origin) => !knownOrigins.has(origin));
  await saveAllSitesOrigins(api, webPatterns([ALL_SITES_PATTERN, ...previous, ...newlyAdded]));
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
  let remaining: string[] = [];
  if (addedOrigins.length > 0) {
    const granted = await grantedOrigins(api, addedOrigins);
    if (granted.length > 0) {
      await api.permissions.remove({ origins: granted });
    }
    remaining = await grantedOrigins(api, granted);
  }
  if ((storedMode !== undefined && storedMode !== "manual") || addedOrigins.length > 0) {
    await saveAccessModeState(api, { mode: "manual", origins: remaining });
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
  if (mode === "manual") {
    await saveAccessModeState(api, { mode: "manual" });
    await syncAccessMode(api);
    const left = await readAllSitesOrigins(api);
    if (left.length > 0 || (await hasAllSitesAccess(api))) {
      throw new Error("Missing confirmation of permission removal");
    }
    return;
  }
  const previous = await readAllSitesOrigins(api);
  const origins =
    addedOrigins === undefined
      ? undefined
      : webPatterns([ALL_SITES_PATTERN, ...previous, ...addedOrigins]);
  await saveAccessModeState(api, { mode, ...(origins !== undefined && { origins }) });
};

/** Records automatic opening on first authenticated session in manual and offer modes. */
export const recordFirstSignIn = async (api: PageSettingsApi, pattern: string): Promise<void> => {
  if ((await effectiveAccessMode(api)) !== "auto") {
    await startAutoOpen(api, pattern);
  }
};

type SettingChange = Extract<
  ParsedMessage,
  { type: "access-mode" | "first-sign-in" | "interface-language" | "setting" }
>;

const applySiteSetting = async (
  api: OpenTabsApi & PageSettingsApi,
  change: Extract<SettingChange, { type: "first-sign-in" | "setting" }>,
): Promise<void> => {
  const { pattern } = change;
  if (!(await hasAccess(api, pattern))) {
    throw new Error(`permissions.contains(${pattern}): false`);
  }
  if (change.type === "first-sign-in") {
    await recordFirstSignIn(api, pattern);
  } else if (change.key === "banner") {
    await setBannerHidden(api, pattern, !change.isOn);
    void notifyBannerSetting(api, pattern, !change.isOn);
  } else {
    await setAutoOpen(api, pattern, change.isOn);
  }
};

/** Applies one queued setting or global access-mode change from popup, options, welcome, or app. */
export const applyBackgroundSetting = async (
  api: OpenTabsApi & PageSettingsApi & RegistrationApi,
  change: SettingChange,
  report: (error: unknown) => void,
): Promise<void> => {
  if (change.type === "interface-language") {
    await api.storage.local.set({ [LANGUAGE_KEY]: change.locale });
    return;
  }
  if (change.type === "access-mode") {
    await applyAccessMode(api, change.mode, change.addedOrigins);
    await syncPageScript(api);
    if (change.mode !== "manual") {
      void (async () => {
        try {
          await updateOpenTabs(api);
        } catch (error) {
          report(error);
        }
      })();
    }
    return;
  }
  await applySiteSetting(api, change);
};

/** Returns only presentation settings for a permitted judge host; never exposes app data or sessions. */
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
  const [choices, hiddenBanners, mode, locale] = await Promise.all([
    readChoices(api),
    readHiddenBanners(api),
    effectiveAccessMode(api),
    readLocale(api),
  ]);
  const explicit = new Map(choices).get(pattern);
  const isAutoOpen = isAutoOpenEnabled(mode, explicit);
  return {
    isAutoOpen,
    locale,
    isBannerHidden: hiddenBanners.includes(pattern),
  };
};
