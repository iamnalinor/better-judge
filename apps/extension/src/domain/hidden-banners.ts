import type { SettingsStorage } from "./settings-storage.ts";

export const BANNERS_KEY = "hidden-banners";

/** Host patterns where the user has switched the banner off. */
export const readHiddenBanners = async ({ storage }: SettingsStorage): Promise<string[]> => {
  const items = await storage.local.get(BANNERS_KEY);
  const stored = items[BANNERS_KEY];
  return Array.isArray(stored) ? stored.filter((item) => typeof item === "string") : [];
};

export const setBannerHidden = async (
  api: SettingsStorage,
  pattern: string,
  isHidden: boolean,
): Promise<void> => {
  const hidden = await readHiddenBanners(api);
  const others = hidden.filter((item) => item !== pattern);
  await api.storage.local.set({ [BANNERS_KEY]: isHidden ? [...others, pattern] : others });
};

export const forgetHiddenBanners = async (
  api: SettingsStorage,
  hasAccess: (pattern: string) => Promise<boolean>,
): Promise<void> => {
  const hidden = await readHiddenBanners(api);
  const kept = await Promise.all(
    hidden.map(async (pattern) => ((await hasAccess(pattern)) ? [pattern] : [])),
  );
  const left = kept.flat();
  if (left.length !== hidden.length) {
    await api.storage.local.set({ [BANNERS_KEY]: left });
  }
};
