import type { PageSettings } from "../domain/messages.ts";
import type { SettingsStorage } from "../domain/settings-storage.ts";

import { readAutoOpen } from "../domain/auto-open.ts";
import { readHiddenBanners } from "../domain/hidden-banners.ts";
import { hostPattern, isJudgeServer } from "../domain/judge-address.ts";
import { hasAccess } from "./open-tabs.ts";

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
  const [autoOpen, hiddenBanners] = await Promise.all([readAutoOpen(api), readHiddenBanners(api)]);
  return {
    isAutoOpen: autoOpen.includes(pattern),
    isBannerHidden: hiddenBanners.includes(pattern),
  };
};
