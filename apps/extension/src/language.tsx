import { browser } from "@wxt-dev/browser";
import { type ReactNode, useEffect, useRef, useState } from "react";

import type { Locale } from "@better-judge/contract";

import { detectLocale, isLocale, LanguageProvider } from "@better-judge/app-shell";
import { safeDiagnostic } from "@better-judge/transport-ext";
import { ErrorPanel, localizeDiagnostic, useMessages } from "@better-judge/ui";

import { backgroundReply } from "./background-reply.ts";
import { LANGUAGE_KEY, readLocale } from "./domain/locale.ts";
import { reportStartupError } from "./startup-error.ts";

const LanguageSaveError = ({ detail }: { readonly detail: string }) => {
  const ui = useMessages();
  return <ErrorPanel compact summary={localizeDiagnostic(detail, ui)} title="Better Judge" />;
};

export const ExtensionLanguage = ({ children }: { readonly children: ReactNode }) => {
  const [locale, setLocale] = useState<Locale>();
  const [saveError, setSaveError] = useState<string>();
  const confirmedRef = useRef<Locale | undefined>(undefined);
  const writeIdRef = useRef(0);
  useEffect(() => {
    let isPending = true;
    const onChange = (changes: Record<string, { newValue?: unknown }>) => {
      const value = changes[LANGUAGE_KEY]?.newValue;
      if (!isLocale(value)) {
        return;
      }

      isPending = false;
      writeIdRef.current += 1;
      confirmedRef.current = value;
      setSaveError(undefined);
      setLocale(value);
    };
    browser.storage.local.onChanged.addListener(onChange);
    const load = async () => {
      try {
        const saved = await readLocale(browser);
        if (isPending) {
          confirmedRef.current = saved;
          setLocale(saved);
        }
      } catch (error) {
        if (isPending) {
          const fallback = detectLocale(navigator.languages);
          confirmedRef.current = fallback;
          setLocale(fallback);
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
    const writeId = writeIdRef.current + 1;
    writeIdRef.current = writeId;
    setSaveError(undefined);
    setLocale(value);
    try {
      backgroundReply(
        await browser.runtime.sendMessage({ type: "interface-language", locale: value }),
      );
      if (writeIdRef.current === writeId) {
        confirmedRef.current = value;
      }
    } catch (error) {
      if (writeIdRef.current === writeId && confirmedRef.current !== undefined) {
        setLocale(confirmedRef.current);
      }
      setSaveError(safeDiagnostic(error));
      void reportStartupError("storage.local.set interface language", error);
    }
  };
  return (
    <LanguageProvider locale={locale} onChange={select}>
      {saveError !== undefined && <LanguageSaveError detail={saveError} />}
      {children}
    </LanguageProvider>
  );
};
