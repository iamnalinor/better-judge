import {
  type FocusEvent,
  type JSX,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import type { Language, LanguageId } from "@better-judge/contract";

import { useMessages } from "../../i18n/messages.ts";
import { ChevronDown } from "../../kit/primitives/icons.tsx";
import { CompilerArgsModal, type LangCompileOptionsConfig } from "./compiler-args-modal.tsx";
import { formatLangDisplay } from "./compiler-settings.ts";
import { LangOptionsMenu } from "./lang-options-menu.tsx";

export type { LangCompileOptionsConfig } from "./compiler-args-modal.tsx";

export type LangPickerProps = {
  readonly languages: readonly Language[];
  readonly value?: LanguageId;
  readonly onChange: (id: LanguageId) => void;
  readonly disabled?: boolean;
  readonly compileOptions?: LangCompileOptionsConfig;
};

const useLangMenu = (isDisabled: boolean, languageCount: number) => {
  const isUnavailable = isDisabled || languageCount === 0;
  const [isOpen, setIsOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  if (isUnavailable && isOpen) {
    setIsOpen(false);
  }

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (
        target instanceof Node &&
        (boxRef.current?.contains(target) === true || menuRef.current?.contains(target) === true)
      ) {
        return;
      }
      setIsOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [isOpen]);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeAndFocus = (): void => {
    setIsOpen(false);
    triggerRef.current?.focus();
  };
  const openWithKeyboard = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) {
      return;
    }
    event.preventDefault();
    setIsOpen(true);
  };
  const dismissWithKeyboard = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!isOpen || event.key !== "Escape") {
      return;
    }
    event.preventDefault();
    closeAndFocus();
  };
  const dismissOnBlur = (event: FocusEvent<HTMLDivElement>): void => {
    const related = event.relatedTarget;
    if (
      related instanceof Node &&
      !event.currentTarget.contains(related) &&
      menuRef.current?.contains(related) !== true
    ) {
      setIsOpen(false);
    }
  };
  return {
    boxRef,
    closeAndFocus,
    dismissWithKeyboard,
    dismissOnBlur,
    isOpen,
    isUnavailable,
    menuRef,
    openWithKeyboard,
    setIsOpen,
    triggerRef,
  };
};

const LangTrigger = ({
  current,
  isOpen,
  isUnavailable,
  listId,
  onClick,
  onKeyDown,
  triggerRef,
}: {
  readonly current: Language;
  readonly isOpen: boolean;
  readonly isUnavailable: boolean;
  readonly listId: string;
  readonly onClick: () => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
}): JSX.Element => {
  const m = useMessages();
  const display = formatLangDisplay(current);
  return (
    <button
      aria-controls={isOpen ? listId : undefined}
      aria-expanded={isOpen}
      aria-haspopup="listbox"
      aria-label={m.languageLabel(display.label)}
      className={`bj-press hit-44 relative flex h-8 max-w-full min-w-0 items-center gap-1.5 rounded-md border-0 px-2 text-footnote not-disabled:hover:bg-wash disabled:opacity-50 ${isOpen ? "bg-wash" : "bg-transparent"}`}
      disabled={isUnavailable}
      onClick={onClick}
      onKeyDown={onKeyDown}
      ref={triggerRef}
      title={display.detail ?? current.name}
      type="button"
    >
      <span className="min-w-0 truncate font-semibold text-ink">{display.label}</span>
      <ChevronDown
        className={`flex-none text-faint transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
        size={14}
      />
    </button>
  );
};

/** Dropdown language selector sourced strictly from the problem's allowed languages. */
export const LangPicker = ({
  compileOptions,
  disabled = false,
  languages,
  onChange,
  value,
}: LangPickerProps): JSX.Element | null => {
  const {
    boxRef,
    closeAndFocus,
    dismissOnBlur,
    dismissWithKeyboard,
    isOpen,
    isUnavailable,
    menuRef,
    openWithKeyboard,
    setIsOpen,
    triggerRef,
  } = useLangMenu(disabled, languages.length);
  const listId = useId();
  const [modalLangId, setModalLangId] = useState<LanguageId | null>(null);
  // A chooser without a single option picks nothing. Hosts should not have to hide it.
  const [first] = languages;
  if (first === undefined) {
    return null;
  }
  const current = languages.find((item) => item.id === value) ?? first;

  return (
    <div
      className="relative -ml-2 min-w-0"
      onBlur={dismissOnBlur}
      onKeyDown={dismissWithKeyboard}
      ref={boxRef}
    >
      <LangTrigger
        current={current}
        isOpen={isOpen}
        isUnavailable={isUnavailable}
        listId={listId}
        onClick={() => {
          setIsOpen((prev) => !prev);
        }}
        onKeyDown={openWithKeyboard}
        triggerRef={triggerRef}
      />
      {isOpen && (
        <LangOptionsMenu
          currentId={current.id}
          id={listId}
          languages={languages}
          menuRef={menuRef}
          onDismiss={closeAndFocus}
          onOpenSettings={(id) => {
            setIsOpen(false);
            setModalLangId(id);
          }}
          onPick={(id) => {
            onChange(id);
            closeAndFocus();
          }}
          triggerRef={triggerRef}
          {...(compileOptions !== undefined && { compileOptions })}
        />
      )}
      <CompilerArgsModal
        config={compileOptions}
        languageId={modalLangId}
        languages={languages}
        onClose={() => {
          setModalLangId(null);
        }}
      />
    </div>
  );
};
