import { type JSX, type SyntheticEvent, useEffect, useState } from "react";

import type { Language, LanguageId } from "@better-judge/contract";

import { SkeletonBar } from "../../kit/feedback/skeletons.tsx";
import { Modal } from "../../kit/overlays/modal.tsx";
import { Button } from "../../kit/primitives/button.tsx";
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

/** Options and their loading state for one (language, loader) pair: the pair is never ready without its data. */
type PublishedRecord = {
  readonly langId: LanguageId;
  readonly loader: PublishedLangLoader;
  readonly state: PublishedFetchState;
};

const IDLE_PUBLISHED: PublishedFetchState = { kind: "idle" };

const isSameKey = (
  record: PublishedRecord,
  langId: LanguageId,
  loader: PublishedLangLoader,
): boolean => record.langId === langId && record.loader === loader;

const findRecord = (
  records: readonly PublishedRecord[],
  langId: LanguageId,
  loader: PublishedLangLoader,
): PublishedRecord | undefined => records.find((record) => isSameKey(record, langId, loader));

const upsertRecord = (
  records: readonly PublishedRecord[],
  next: PublishedRecord,
): readonly PublishedRecord[] => {
  const index = records.findIndex((record) => isSameKey(record, next.langId, next.loader));
  return index === -1
    ? [...records, next]
    : records.map((record, position) => (position === index ? next : record));
};

const useLazyLangPublishedOptions = (
  langId: LanguageId | undefined,
  loadPublished?: PublishedLangLoader,
): PublishedFetchState => {
  const [records, setRecords] = useState<readonly PublishedRecord[]>([]);
  const current =
    langId === undefined || loadPublished === undefined
      ? undefined
      : findRecord(records, langId, loadPublished);
  const currentState = current?.state ?? IDLE_PUBLISHED;
  const isLoaded = currentState.kind === "loaded";

  useEffect(() => {
    // Options already loaded for this language and loader are reused when the dialog reopens for
    // them, whatever language was opened in between.
    if (langId === undefined || loadPublished === undefined || isLoaded) {
      return;
    }
    const controller = new AbortController();
    const publish = (state: PublishedFetchState): void => {
      setRecords((latest) => upsertRecord(latest, { langId, loader: loadPublished, state }));
    };
    const run = async (): Promise<void> => {
      await Promise.resolve();
      if (isSignalAborted(controller.signal)) {
        return;
      }
      publish({ kind: "loading" });
      try {
        const text = await loadPublished(langId, controller.signal);
        if (!isSignalAborted(controller.signal)) {
          publish({ kind: "loaded", text });
        }
      } catch (error) {
        if (!isSignalAborted(controller.signal)) {
          publish({ kind: "error", message: formatInlineError(error) });
        }
      }
    };
    void run();
    // Loading and failing do not change the dependencies, so the request's own updates never
    // abort it; closing the dialog or switching the language does.
    return () => {
      controller.abort();
    };
  }, [isLoaded, langId, loadPublished]);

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

const CompilerOptionsLoading = ({ showBar }: { readonly showBar: boolean }): JSX.Element => (
  <span
    aria-label="Загрузка аргументов компилятора"
    className="pointer-events-none absolute top-3.5 left-3.5 w-28"
    role="status"
  >
    {showBar && <SkeletonBar className="h-3.5 w-full" />}
  </span>
);

const CompilerArgsFeedback = ({
  defaultValue,
  hasOverride,
  publishedState,
  unsupported,
}: {
  readonly defaultValue: string;
  readonly hasOverride: boolean;
  readonly publishedState: PublishedFetchState;
  readonly unsupported: readonly string[];
}): JSX.Element => (
  <>
    {publishedState.kind === "loaded" && defaultValue !== "" && hasOverride && (
      <p className="m-0 text-caption/snug text-muted">
        По умолчанию: <span className="font-mono">{defaultValue}</span>
      </p>
    )}
    {unsupported.length > 0 && (
      <p className="m-0 text-caption/snug text-warn">
        Не поддерживаются локальным компилятором:{" "}
        <span className="font-mono">{unsupported.join(" ")}</span>
      </p>
    )}
    {publishedState.kind === "error" && (
      <p className="m-0 text-caption/snug text-bad">{publishedState.message}</p>
    )}
  </>
);

const CompilerArgsActions = ({
  canReset,
  isSaveDisabled,
  onReset,
}: {
  readonly canReset: boolean;
  readonly isSaveDisabled: boolean;
  readonly onReset: () => void;
}): JSX.Element => (
  <div className="flex flex-col gap-2">
    <Button className="w-full" disabled={isSaveDisabled} size="md" type="submit" variant="primary">
      Сохранить
    </Button>
    {canReset && (
      <Button className="w-full" onClick={onReset} size="md" type="button" variant="ghost">
        Сбросить к стандартным
      </Button>
    )}
  </div>
);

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
  const canReset = manualOverride !== null || (draft !== null && draft !== defaultValue);

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
      <div className="flex flex-col gap-1.5">
        <div className="relative">
          <textarea
            aria-busy={isLoadingDefault || undefined}
            aria-label="Аргументы компилятора"
            className="block w-full resize-none rounded-lg border border-rule2 bg-paper px-3 py-2.5 font-mono text-footnote leading-[20px] text-ink outline-none focus:border-ink"
            onChange={(event) => {
              setDraft(event.target.value);
            }}
            placeholder={isLoadingDefault ? undefined : "Аргументы компилятора"}
            rows={3}
            spellCheck={false}
            value={inputValue}
          />
          {isLoadingDefault && <CompilerOptionsLoading showBar={draft === null} />}
        </div>
        <CompilerArgsFeedback
          defaultValue={defaultValue}
          hasOverride={manualOverride !== null}
          publishedState={publishedState}
          unsupported={unsupported}
        />
      </div>
      <CompilerArgsActions
        canReset={canReset}
        isSaveDisabled={(isLoadingDefault || isDefaultUnavailable) && draft === null}
        onReset={() => {
          config.setOverride(language.id, null);
          onClose();
        }}
      />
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
  const activeLanguage =
    languageId === null ? undefined : languages.find((item) => item.id === languageId);
  const [lastLanguage, setLastLanguage] = useState<Language | undefined>(activeLanguage);
  if (activeLanguage !== undefined && activeLanguage !== lastLanguage) {
    setLastLanguage(activeLanguage);
  }
  const language = activeLanguage ?? lastLanguage;
  const publishedState = useLazyLangPublishedOptions(activeLanguage?.id, config?.loadPublished);
  if (config === undefined || language === undefined) {
    return null;
  }

  return (
    <Modal
      onClose={onClose}
      open={activeLanguage !== undefined}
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
