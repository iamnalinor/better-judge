import { type Browser, browser } from "@wxt-dev/browser";
import { useEffect, useState } from "react";

import { webPatterns } from "../background/banner-registration.ts";
import { readHiddenBanners } from "../domain/hidden-banners.ts";

export type Site = {
  readonly pattern: string;
  readonly hasBanner: boolean;
  /** Browsers do not let an extension give up the hosts from its manifest. */
  readonly isBuiltIn: boolean;
};

const readSites = async (): Promise<readonly Site[]> => {
  const [{ origins = [] }, hidden] = await Promise.all([
    browser.permissions.getAll(),
    readHiddenBanners(browser),
  ]);
  const { host_permissions: builtIn = [] } =
    browser.runtime.getManifest() as Browser.runtime.ManifestV3;
  return webPatterns(origins).map((pattern) => ({
    pattern,
    hasBanner: !hidden.includes(pattern),
    isBuiltIn: builtIn.includes(pattern),
  }));
};

/** Follows the granted hosts and the banner settings, which other pages can change too. */
export const useSites = (): readonly Site[] | undefined => {
  const [sites, setSites] = useState<readonly Site[]>();
  useEffect(() => {
    let isActive = true;
    const load = async (): Promise<void> => {
      const loaded = await readSites();
      if (isActive) {
        setSites(loaded);
      }
    };
    const onChange = (): void => {
      void load();
    };
    const events = [
      browser.permissions.onAdded,
      browser.permissions.onRemoved,
      browser.storage.local.onChanged,
    ];
    for (const event of events) {
      event.addListener(onChange);
    }
    onChange();
    return () => {
      isActive = false;
      for (const event of events) {
        event.removeListener(onChange);
      }
    };
  }, []);
  return sites;
};
