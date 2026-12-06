import { type JSX, type SyntheticEvent, useEffect, useRef, useState } from "react";

import type { Language, LanguageId } from "@better-judge/contract";

import { Modal } from "../../kit/overlays/modal.tsx";
import { Button } from "../../kit/primitives/button.tsx";
import { Spinner } from "../../kit/primitives/icons.tsx";
import { formatInlineError } from "../parts/error-view.ts";
import { findUnsupportedLocalFlags, formatLangDisplay } from "./compiler-settings.ts";

export type PublishedLangLoader = (
  langId: LanguageId,
  signal: AbortSignal,
) => Promise<string | undefined>;

export type LangCompileOptionsConfig = {
  readonly getOverride: (langId: LanguageId) => null | string;
  readonly setOverride: (langId: LanguageId, next: null | string) => void;
  readonly loadPublished?: PublishedLangLoader | undefined;
};

type PublishedFetchState =
  | { readonly kind: "error"; readonly message: string }
  | { readonly kind: "idle" }
  | { readonly kind: "loaded"; readonly text: string | undefined }
  | { readonly kind: "loading" };

const isSignalAborted = (signal: AbortSignal): boolean => signal.aborted;

type PublishedRecord = {
  readonly langId: LanguageId | undefined;
  readonly loader: PublishedLangLoader | undefined;
  readonly state: PublishedFetchState;
};

type PublishedLoaderKey = {
  readonly langId: LanguageId;
  readonly loader: PublishedLangLoader;
};

const IDLE_PUBLISHED_RECORD: PublishedRecord = {
  langId: undefined,
  loader: undefined,
  state: { kind: "idle" },
};

const isSameLoaderKey = (left: null | PublishedLoaderKey, right: PublishedLoaderKey): boolean =>
  left !== null && left.langId === right.langId && left.loader === right.loader;

const useLazyLangPublishedOptions = (
  langId: LanguageId | undefined,
  loadPublished?: PublishedLangLoader,
): PublishedFetchState => {
  const [record, setRecord] = useState<PublishedRecord>(IDLE_PUBLISHED_RECORD);
  // Options already loaded for this loader are reused when the dialog reopens for the same language.
  const loadedRef = useRef<null | PublishedLoaderKey>(null);

  useEffect(() => {
    if (langId === undefined || loadPublished === undefined) {
      return;
    }
    const loaderKey = { langId, loader: loadPublished };
    if (isSameLoaderKey(loadedRef.current, loaderKey)) {
      return;
    }
    const controller = new AbortController();
    const run = async (): Promise<void> => {
      await Promise.resolve();
      if (isSignalAborted(controller.signal)) {
        return;
      }
      setRecord({ langId, loader: loadPublished, state: { kind: "loading" } });
      try {
        const text = await loadPublished(langId, controller.signal);
        if (!isSignalAborted(controller.signal)) {
          loadedRef.current = loaderKey;
          setRecord({ langId, loader: loadPublished, state: { kind: "loaded", text } });
        }
      } catch (error) {
        if (!isSignalAborted(controller.signal)) {
          setRecord({
            langId,
            loader: loadPublished,
            state: { kind: "error", message: formatInlineError(error) },
          });
        }
      }
    };
    void run();
    // The cleanup must depend on the loader only: a state update of this request must not abort it.
    return () => {
      controller.abort();
    };
  }, [langId, loadPublished]);

  const currentState: PublishedFetchState =
    record.langId === langId && record.loader === loadPublished ? record.state : { kind: "idle" };

  return loadPublished === undefined ? { kind: "loaded", text: undefined } : currentState;
};

export const GearIcon = ({ size = 14 }: { readonly size?: number }): JSX.Element => (
  <svg
    aria-hidden="true"
    fill="none"
    height={size}
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="1.9"
    viewBox="0 0 24 24"
    width={size}
  >
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
  </svg>
);

const resolveFieldValues = (manualOverride: null | string, publishedState: PublishedFetchState) => {
  const defaultValue = publishedState.kind === "loaded" ? (publishedState.text ?? "") : "";
  const isLoadingDefault =
    manualOverride === null &&
    (publishedState.kind === "loading" || publishedState.kind === "idle");
  return {
    defaultValue,
    initialValue: manualOverride ?? defaultValue,
    // Saving an untouched field would silently store an override that hides the published options.
    isDefaultUnavailable: manualOverride === null && publishedState.kind === "error",
    isLoadingDefault,
  };
};

export type CompilerArgsModalProps = {
  readonly config?: LangCompileOptionsConfig | undefined;
  readonly languages: readonly Language[];
  readonly languageId: LanguageId | null;
  readonly onClose: () => void;
};

const CompilerArgsModalBody = ({
  config,
  language,
  onClose,
  publishedState,
}: {
  readonly config: LangCompileOptionsConfig;
  readonly language: Language;
  readonly onClose: () => void;
  readonly publishedState: PublishedFetchState;
}): JSX.Element => {
  const [draft, setDraft] = useState<null | string>(null);
  const manualOverride = config.getOverride(language.id);
  const { defaultValue, initialValue, isDefaultUnavailable, isLoadingDefault } = resolveFieldValues(
    manualOverride,
    publishedState,
  );
  const inputValue = draft ?? initialValue;
  const unsupported = findUnsupportedLocalFlags(inputValue, language);

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const isMatchingDefault = publishedState.kind === "loaded" && inputValue === defaultValue;
    config.setOverride(language.id, isMatchingDefault ? null : inputValue);
    onClose();
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
      <div className="flex flex-col gap-1.5">
        <div className="relative">
          <textarea
            aria-label="Аргументы компилятора"
            className="block w-full resize-none rounded-lg border border-rule2 bg-paper px-3 py-2.5 font-mono text-footnote leading-[20px] text-ink outline-none focus:border-ink"
            onChange={(event) => {
              setDraft(event.target.value);
            }}
            placeholder={isLoadingDefault ? "Загружаем…" : "Аргументы компилятора"}
            rows={3}
            spellCheck={false}
            value={inputValue}
          />
          {isLoadingDefault && (
            <span className="pointer-events-none absolute top-3 right-3 text-faint">
              <Spinner size={14} />
            </span>
          )}
        </div>
        {unsupported.length > 0 && (
          <p className="m-0 text-caption/snug text-warn">
            Не поддерживаются локальным компилятором:{" "}
            <span className="font-mono">{unsupported.join(" ")}</span>
          </p>
        )}
        {publishedState.kind === "error" && (
          <p className="m-0 text-caption/snug text-bad">{publishedState.message}</p>
        )}
      </div>
      <Button
        className="w-full"
        disabled={(isLoadingDefault || isDefaultUnavailable) && draft === null}
        size="md"
        type="submit"
        variant="primary"
      >
        Сохранить
      </Button>
    </form>
  );
};

/** Modal dialog for editing local-only compiler arguments with live unsupported-flag warning. */
export const CompilerArgsModal = ({
  config,
  languageId,
  languages,
  onClose,
}: CompilerArgsModalProps): JSX.Element | null => {
  const language =
    languageId === null ? undefined : languages.find((item) => item.id === languageId);
  const publishedState = useLazyLangPublishedOptions(language?.id, config?.loadPublished);
  if (config === undefined || language === undefined) {
    return null;
  }

  return (
    <Modal
      onClose={onClose}
      open
      size="sm"
      title={`Флаги для локального запуска ${formatLangDisplay(language).label}`}
    >
      <CompilerArgsModalBody
        config={config}
        key={language.id}
        language={language}
        onClose={onClose}
        publishedState={publishedState}
      />
    </Modal>
  );
};
