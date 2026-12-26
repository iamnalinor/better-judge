const KEY = "hidden-banners";

export type BannerSettingsApi = {
  readonly storage: {
    readonly local: {
      readonly get: (key: string) => Promise<Record<string, unknown>>;
      readonly set: (items: Record<string, unknown>) => Promise<void>;
    };
  };
};

/** Host patterns where the user has switched the banner off. */
export const readHiddenBanners = async ({ storage }: BannerSettingsApi): Promise<string[]> => {
  const items = await storage.local.get(KEY);
  const stored = items[KEY];
  return Array.isArray(stored) ? stored.filter((item) => typeof item === "string") : [];
};

export const setBannerHidden = async (
  api: BannerSettingsApi,
  pattern: string,
  isHidden: boolean,
): Promise<void> => {
  const hidden = await readHiddenBanners(api);
  const others = hidden.filter((item) => item !== pattern);
  await api.storage.local.set({ [KEY]: isHidden ? [...others, pattern] : others });
};
