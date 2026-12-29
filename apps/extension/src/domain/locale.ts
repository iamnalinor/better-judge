import type { Locale } from "@better-judge/contract";

import { detectLocale, isLocale } from "@better-judge/app-shell";

import type { SettingsStorage } from "./settings-storage.ts";

export const LANGUAGE_KEY = "interface-language";

export const readLocale = async ({ storage }: SettingsStorage): Promise<Locale> => {
  const stored = await storage.local.get(LANGUAGE_KEY);
  const value = stored[LANGUAGE_KEY];
  return isLocale(value) ? value : detectLocale(navigator.languages);
};

/** Only the background initializes an empty profile. A manual selection is a plain locale code. */
export const initializeLocale = async ({ storage }: SettingsStorage): Promise<void> => {
  const stored = await storage.local.get(LANGUAGE_KEY);
  const value = stored[LANGUAGE_KEY];
  if (!isLocale(value)) {
    await storage.local.set({ [LANGUAGE_KEY]: detectLocale(navigator.languages) });
  }
};
