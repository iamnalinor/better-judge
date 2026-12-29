import { browser } from "@wxt-dev/browser";
import { type ReactNode, useEffect, useState } from "react";

import type { Locale } from "@better-judge/contract";

import { detectLocale, isLocale, LanguageProvider } from "@better-judge/app-shell";

import { LANGUAGE_KEY, readLocale } from "./domain/locale.ts";
import { reportStartupError } from "./startup-error.ts";

export const ExtensionLanguage = ({ children }: { readonly children: ReactNode }) => {
  const [locale, setLocale] = useState<Locale>();
  useEffect(() => {
    let isPending = true;
    const onChange = (changes: Record<string, { newValue?: unknown }>) => {
      const value = changes[LANGUAGE_KEY]?.newValue;
      if (!isLocale(value)) {
        return;
      }

      isPending = false;
      setLocale(value);
    };
    browser.storage.local.onChanged.addListener(onChange);
    const load = async () => {
      try {
        const saved = await readLocale(browser);
        if (isPending) {
          setLocale(saved);
        }
      } catch (error) {
        if (isPending) {
          setLocale(detectLocale(navigator.languages));
        }
        void reportStartupError("storage.local.get interface language", error);
      }
    };
    void load();
    return () => {
      isPending = false;
      browser.storage.local.onChanged.removeListener(onChange);
    };
  }, []);
  if (locale === undefined) {
    return null;
  }
  const select = async (value: Locale) => {
    setLocale(value);
    try {
      await browser.storage.local.set({ [LANGUAGE_KEY]: value });
    } catch (error) {
      void reportStartupError("storage.local.set interface language", error);
    }
  };
  return (
    <LanguageProvider locale={locale} onChange={select}>
      {children}
    </LanguageProvider>
  );
};
