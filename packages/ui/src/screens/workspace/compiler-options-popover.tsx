import { type CSSProperties, type JSX, type RefObject, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { AppliedCompileOptions, Language } from "@better-judge/contract";

import { Spinner } from "../../kit/primitives/icons.tsx";
import { CompilerFlagsSummary } from "./compiler-flags-summary.tsx";
import {
  type PublishedFetchState,
  type PublishedLoader,
  useDismissPopover,
  useLazyPublishedOptions,
  usePopoverPosition,
} from "./compiler-options-hooks.ts";

const GearIcon = ({ size = 14 }: { readonly size?: number }): JSX.Element => (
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

const resolveArgsFieldState = (
  manualOverride: null | string,
  publishedState: PublishedFetchState,
): {
  readonly defaultValue: string;
  readonly inputValue: string;
  readonly isLoadingDefault: boolean;
  readonly isModified: boolean;
} => {
  const defaultValue = publishedState.kind === "loaded" ? (publishedState.text ?? "") : "";
  const isModified = manualOverride !== null;
  const isLoadingDefault =
    !isModified && (publishedState.kind === "loading" || publishedState.kind === "idle");
  return {
    defaultValue,
    inputValue: manualOverride ?? defaultValue,
    isLoadingDefault,
    isModified,
  };
};

const CompileArgsPopover = ({
  hasRunWithCurrentSetting,
  lastApplied = null,
  manualOverride,
  onChangeOverride,
  popoverRef,
  publishedState,
  style,
}: {
  readonly hasRunWithCurrentSetting: boolean;
  readonly lastApplied?: AppliedCompileOptions | null | undefined;
  readonly manualOverride: null | string;
  readonly onChangeOverride: (next: null | string) => void;
  readonly popoverRef: RefObject<HTMLDivElement | null>;
  readonly publishedState: PublishedFetchState;
  readonly style: CSSProperties;
}): JSX.Element => {
  const { defaultValue, inputValue, isLoadingDefault, isModified } = resolveArgsFieldState(
    manualOverride,
    publishedState,
  );

  return (
    <div
      aria-label="Аргументы компилятора"
      className="bj-fade-in fixed z-50 flex flex-col gap-2 rounded-[10px] border border-rule bg-card p-3 text-footnote text-ink shadow-lg"
      ref={popoverRef}
      role="dialog"
      style={style}
    >
      <div className="flex items-center justify-between gap-2">
        <label className="text-caption font-medium text-muted" htmlFor="bj-local-compile-args">
          Аргументы компилятора
        </label>
        {isModified && (
          <button
            className="bj-press border-0 bg-transparent p-0 text-caption text-muted hover:text-ink"
            onClick={() => {
              onChangeOverride(null);
            }}
            type="button"
          >
            Сбросить
          </button>
        )}
      </div>
      <div className="relative">
        <input
          aria-label="Аргументы компилятора"
          className="h-8 w-full rounded-md border border-rule2 bg-paper px-2.5 font-mono text-caption text-ink outline-none focus:border-ink"
          id="bj-local-compile-args"
          onChange={(event) => {
            const next = event.target.value;
            const isMatchingDefault = publishedState.kind === "loaded" && next === defaultValue;
            onChangeOverride(isMatchingDefault ? null : next);
          }}
          placeholder={isLoadingDefault ? "Загружаем…" : "По умолчанию"}
          spellCheck={false}
          type="text"
          value={inputValue}
        />
        {isLoadingDefault && (
          <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-faint">
            <Spinner size={12} />
          </span>
        )}
      </div>
      <p className="m-0 text-caption text-faint">Только для локального запуска</p>
      {publishedState.kind === "error" && (
        <p className="m-0 text-caption text-bad">{publishedState.message}</p>
      )}
      {hasRunWithCurrentSetting && <CompilerFlagsSummary compileOptions={lastApplied} />}
    </div>
  );
};

export type LocalCompileSettingsButtonProps = {
  readonly language?: Language | undefined;
  readonly manualOverride: null | string;
  readonly onChangeOverride: (next: null | string) => void;
  readonly loadPublishedCompilerOptions?: PublishedLoader | undefined;
  readonly lastApplied?: AppliedCompileOptions | null | undefined;
  readonly hasRunWithCurrentSetting?: boolean;
};

/** Quiet borderless gear icon placed in the language selector with a single-field compile args popover. */
export const LocalCompileSettingsButton = ({
  hasRunWithCurrentSetting = false,
  language,
  lastApplied = null,
  loadPublishedCompilerOptions,
  manualOverride,
  onChangeOverride,
}: LocalCompileSettingsButtonProps): JSX.Element | null => {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const style = usePopoverPosition(isOpen, triggerRef);
  const publishedState = useLazyPublishedOptions(isOpen, loadPublishedCompilerOptions);

  useDismissPopover({
    isOpen,
    onClose: () => {
      setIsOpen(false);
    },
    popoverRef,
    triggerRef,
  });

  if (language === undefined) {
    return null;
  }

  const isModified = manualOverride !== null;

  return (
    <>
      <button
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-label="Параметры локальной компиляции"
        className={`bj-press hit-44 relative inline-flex size-8 items-center justify-center rounded-md border-0 not-disabled:hover:bg-wash not-disabled:hover:text-ink ${
          isOpen ? "bg-wash text-ink" : "bg-transparent text-faint"
        }`}
        onClick={() => {
          setIsOpen((prev) => !prev);
        }}
        ref={triggerRef}
        title="Аргументы локальной компиляции"
        type="button"
      >
        <GearIcon size={14} />
        {isModified && (
          <span
            aria-hidden="true"
            className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-brand-mark"
          />
        )}
      </button>
      {isOpen &&
        createPortal(
          <CompileArgsPopover
            hasRunWithCurrentSetting={hasRunWithCurrentSetting}
            lastApplied={lastApplied}
            manualOverride={manualOverride}
            onChangeOverride={onChangeOverride}
            popoverRef={popoverRef}
            publishedState={publishedState}
            style={style}
          />,
          document.body,
        )}
    </>
  );
};
