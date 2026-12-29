import { type Browser, browser } from "@wxt-dev/browser";
import { useEffect, useState } from "react";

import {
  ACCESS_MODE_KEY,
  type AccessMode,
  ALL_SITES_ORIGINS_KEY,
  hasAllSitesAccess,
  optionalHostOrigins,
  readAllSitesOrigins,
  readStoredAccessMode,
} from "../domain/access-mode.ts";
import { AUTO_OPEN_KEY, isAutoOpenEnabled, readChoices } from "../domain/auto-open.ts";
import { BANNERS_KEY, readHiddenBanners } from "../domain/hidden-banners.ts";
import { webPatterns } from "../domain/sites.ts";
import { useBrowserOperation } from "../permissions/browser-operations.tsx";

export type Site = {
  readonly pattern: string;
  readonly isCovered: boolean;
  readonly hasBanner: boolean;
  /** Its sign-in pages open in Better Judge without a click. */
  readonly isAutoOpen: boolean;
  /** Browsers do not let an extension give up the hosts from its manifest. */
  readonly isBuiltIn: boolean;
};

export type AccessModeState = {
  readonly allSiteOrigins: readonly string[];
  readonly effectiveMode: AccessMode;
  readonly existingOrigins: readonly string[];
  readonly hasBroadPermission: boolean;
  readonly hasStoredChoice: boolean;
  readonly isLoaded: boolean;
};

export type SettingsSnapshot = {
  readonly access: AccessModeState;
  readonly sites: readonly Site[];
};

const readSnapshot = async (): Promise<SettingsSnapshot> => {
  const manifest = browser.runtime.getManifest() as Browser.runtime.ManifestV3;
  const { host_permissions: builtIn = [] } = manifest;
  const [{ origins = [] }, hidden, choices, allSitesOrigins, storedMode, isBroad] =
    await Promise.all([
      browser.permissions.getAll(),
      readHiddenBanners(browser),
      readChoices(browser),
      readAllSitesOrigins(browser),
      readStoredAccessMode(browser),
      hasAllSitesAccess(browser),
    ]);
  const effectiveMode = storedMode === undefined || !isBroad ? "manual" : storedMode;
  const autoOpen = new Map(choices);
  const broadOnly = new Set(allSitesOrigins);
  const known = webPatterns([...origins, ...builtIn, ...hidden, ...autoOpen.keys()]);
  const sites = await Promise.all(
    known.map(async (pattern) => {
      const hasExplicitSetting = hidden.includes(pattern) || autoOpen.has(pattern);
      const isHiddenBroad =
        broadOnly.has(pattern) && !builtIn.includes(pattern) && !hasExplicitSetting;
      if (
        isHiddenBroad ||
        pattern.slice(0, -2).includes("*") ||
        !(await browser.permissions.contains({ origins: [pattern] }))
      ) {
        return [];
      }
      return [
        {
          pattern,
          isCovered: (isBroad && pattern.startsWith("https://")) || broadOnly.has(pattern),
          isAutoOpen: isAutoOpenEnabled(effectiveMode, autoOpen.get(pattern)),
          hasBanner: !hidden.includes(pattern),
          isBuiltIn: builtIn.includes(pattern),
        },
      ];
    }),
  );
  return {
    sites: sites.flat(),
    access: {
      allSiteOrigins: optionalHostOrigins(manifest),
      effectiveMode,
      existingOrigins: webPatterns(origins),
      hasBroadPermission: isBroad,
      hasStoredChoice: storedMode !== undefined,
      isLoaded: true,
    },
  };
};

export const defaultAccessModeState = (): AccessModeState => {
  const manifest = browser.runtime.getManifest() as Browser.runtime.ManifestV3;
  return {
    allSiteOrigins: optionalHostOrigins(manifest),
    effectiveMode: "manual",
    existingOrigins: [],
    hasBroadPermission: false,
    hasStoredChoice: false,
    isLoaded: false,
  };
};

/** Follows the granted hosts, global mode, and site settings across all extension views. */
export const useSettingsSnapshot = (
  initialRevision = 0,
  isPaused = false,
): SettingsSnapshot | undefined => {
  const run = useBrowserOperation();
  const [snapshot, setSnapshot] = useState<SettingsSnapshot>();
  useEffect(() => {
    // Permission events can expose temporary grants before the mode has been saved.
    // Keep the last complete list and read again when the operation settles.
    if (isPaused) {
      return;
    }
    let revision = initialRevision;
    let isActive = true;
    const onChange = (): void => {
      revision += 1;
      const current = revision;
      const isCurrent = () => isActive && current === revision;
      const load = async (): Promise<void> => {
        const loaded = await readSnapshot();
        if (isCurrent()) {
          setSnapshot(loaded);
        }
      };
      void run("permissions.getAll / storage.local.get", load(), isCurrent);
    };
    const onSettings = (changes: object): void => {
      if (
        Object.hasOwn(changes, BANNERS_KEY) ||
        Object.hasOwn(changes, AUTO_OPEN_KEY) ||
        Object.hasOwn(changes, ACCESS_MODE_KEY) ||
        Object.hasOwn(changes, ALL_SITES_ORIGINS_KEY)
      ) {
        onChange();
      }
    };
    browser.permissions.onAdded.addListener(onChange);
    browser.permissions.onRemoved.addListener(onChange);
    browser.storage.local.onChanged.addListener(onSettings);
    onChange();
    return () => {
      isActive = false;
      browser.permissions.onAdded.removeListener(onChange);
      browser.permissions.onRemoved.removeListener(onChange);
      browser.storage.local.onChanged.removeListener(onSettings);
    };
  }, [run, initialRevision, isPaused]);
  return snapshot;
};
