import type { Locale } from "@better-judge/contract";

import { isLocale } from "@better-judge/app-shell";

const MOCK_LOCALE_KEY = "mock-locale";

export const readMockLocale = (): Locale => {
  try {
    return localStorage.getItem(MOCK_LOCALE_KEY) === "en" ? "en" : "ru";
  } catch {
    return "ru";
  }
};

export const writeMockLocale = (value: Locale): void => {
  try {
    localStorage.setItem(MOCK_LOCALE_KEY, value);
  } catch {
    // Allow switching the workbench language in memory when storage is blocked.
  }
};

export const mockLocaleFromEvent = (event: StorageEvent): Locale | undefined =>
  event.key === MOCK_LOCALE_KEY && isLocale(event.newValue) ? event.newValue : undefined;
