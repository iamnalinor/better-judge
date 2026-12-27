import { type Browser, browser } from "@wxt-dev/browser";
import { useEffect, useState } from "react";

import { AUTO_OPEN_KEY, readChoices } from "../domain/auto-open.ts";
import { BANNERS_KEY, readHiddenBanners } from "../domain/hidden-banners.ts";
import { webPatterns } from "../domain/sites.ts";
import { useBrowserOperation } from "../permissions/browser-operations.tsx";

export type Site = {
  readonly pattern: string;
  readonly hasBanner: boolean;
  /** Its sign-in pages open in Better Judge without a click. */
  readonly isAutoOpen: boolean;
  /** Browsers do not let an extension give up the hosts from its manifest. */
  readonly isBuiltIn: boolean;
};

const readSites = async (): Promise<readonly Site[]> => {
  const [{ origins = [] }, hidden, choices] = await Promise.all([
    browser.permissions.getAll(),
    readHiddenBanners(browser),
    readChoices(browser),
  ]);
  const { host_permissions: builtIn = [] } =
    browser.runtime.getManifest() as Browser.runtime.ManifestV3;
  const autoOpen = new Map(choices);
  const known = webPatterns([...origins, ...builtIn, ...hidden, ...autoOpen.keys()]);
  const sites = await Promise.all(
    known.map(async (pattern) => {
      if (
        pattern.slice(0, -2).includes("*") ||
        !(await browser.permissions.contains({ origins: [pattern] }))
      ) {
        return [];
      }
      return [
        {
          pattern,
          isAutoOpen: autoOpen.get(pattern) === true,
          hasBanner: !hidden.includes(pattern),
          isBuiltIn: builtIn.includes(pattern),
        },
      ];
    }),
  );
  return sites.flat();
};

/** Follows the granted hosts and the banner settings, which other pages can change too. */
export const useSites = (initialRevision = 0): readonly Site[] | undefined => {
  const run = useBrowserOperation();
  const [sites, setSites] = useState<readonly Site[]>();
  useEffect(() => {
    let revision = initialRevision;
    const onChange = (): void => {
      revision += 1;
      const current = revision;
      const isCurrent = () => current === revision;
      const load = async (): Promise<void> => {
        const loaded = await readSites();
        if (isCurrent()) {
          setSites(loaded);
        }
      };
      void run("permissions.getAll / storage.local.get", load(), isCurrent);
    };
    const onSettings = (changes: object): void => {
      if (Object.hasOwn(changes, BANNERS_KEY) || Object.hasOwn(changes, AUTO_OPEN_KEY)) {
        onChange();
      }
    };
    browser.permissions.onAdded.addListener(onChange);
    browser.permissions.onRemoved.addListener(onChange);
    browser.storage.local.onChanged.addListener(onSettings);
    onChange();
    return () => {
      revision += 1;
      browser.permissions.onAdded.removeListener(onChange);
      browser.permissions.onRemoved.removeListener(onChange);
      browser.storage.local.onChanged.removeListener(onSettings);
    };
  }, [run, initialRevision]);
  return sites;
};
