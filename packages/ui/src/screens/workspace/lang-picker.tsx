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

import { Check, ChevronDown } from "../../kit/primitives/icons.tsx";
import {
  CompilerArgsModal,
  GearIcon,
  type LangCompileOptionsConfig,
} from "./compiler-args-modal.tsx";
import { formatLangDisplay, hasLocalCompileFlags } from "./compiler-settings.ts";

export type { LangCompileOptionsConfig } from "./compiler-args-modal.tsx";

export type LangPickerProps = {
  readonly languages: readonly Language[];
  readonly value?: LanguageId;
  readonly onChange: (id: LanguageId) => void;
  readonly disabled?: boolean;
  readonly compileOptions?: LangCompileOptionsConfig;
};

const EMPTY_LANGUAGE = { shortName: "Язык не задан", name: "", id: undefined };

const useDropdownDismiss = (
  isOpen: boolean,
  boxRef: RefObject<HTMLDivElement | null>,
  onClose: () => void,
): void => {
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handlePointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && boxRef.current?.contains(event.target) !== true) {
        onClose();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [boxRef, isOpen, onClose]);
};

const optionButtons = (menu: HTMLElement): readonly HTMLButtonElement[] => [
  ...menu.querySelectorAll<HTMLButtonElement>('[role="option"]'),
];

const moveOptionFocus = (event: KeyboardEvent<HTMLDivElement>): void => {
  const options = optionButtons(event.currentTarget);
  const position = options.findIndex((option) => option === document.activeElement);
  const next = {
    ArrowDown: () => (position + 1) % options.length,
    ArrowUp: () => (position + options.length - 1) % options.length,
    Home: () => 0,
    End: () => options.length - 1,
  };
  const move = Object.entries(next).find(([key]) => key === event.key)?.[1];
  if (move === undefined || options.length === 0) {
    return;
  }
  event.preventDefault();
  options[move()]?.focus();
};

const LangOptionRow = ({
  compileOptions,
  isSelected,
  item,
  onOpenSettings,
  onPick,
}: {
  readonly compileOptions?: LangCompileOptionsConfig;
  readonly isSelected: boolean;
  readonly item: Language;
  readonly onOpenSettings: (id: LanguageId) => void;
  readonly onPick: (id: LanguageId) => void;
}): JSX.Element => {
  const display = formatLangDisplay(item);
  const canConfigure = compileOptions !== undefined && hasLocalCompileFlags(item);
  const isModified = canConfigure && compileOptions.getOverride(item.id) !== null;

  return (
    <div
      className={`hov flex items-center gap-0.5 rounded-md ${isSelected ? "bg-wash" : "bg-transparent"}`}
    >
      <button
        aria-selected={isSelected}
        className="bj-press grid h-9 min-w-0 flex-1 grid-cols-[16px_auto_1fr] items-center gap-2 rounded-md border-0 bg-transparent px-2 text-left text-footnote"
        onClick={() => {
          onPick(item.id);
        }}
        role="option"
        tabIndex={-1}
        type="button"
      >
        <Check className={isSelected ? "text-ink" : "opacity-0"} size={14} />
        <span className="font-semibold whitespace-nowrap text-ink">{display.label}</span>
        <span className="truncate text-right text-muted">{display.detail ?? ""}</span>
      </button>
      {canConfigure && (
        <button
          aria-label={`Аргументы компилятора: ${display.label}`}
          className="bj-press relative mr-1 inline-flex size-7 flex-none items-center justify-center rounded-sm border-0 bg-transparent text-faint hover:bg-wash2 hover:text-ink"
          onClick={() => {
            onOpenSettings(item.id);
          }}
          title="Аргументы локальной компиляции"
          type="button"
        >
          <GearIcon size={13} />
          {isModified && (
            <span
              aria-hidden="true"
              className="absolute top-1 right-1 size-1.5 rounded-full bg-brand-mark"
            />
          )}
        </button>
      )}
    </div>
  );
};

const LangOptionsMenu = ({
  compileOptions,
  currentId,
  id,
  languages,
  onOpenSettings,
  onPick,
}: {
  readonly compileOptions?: LangCompileOptionsConfig;
  readonly languages: readonly Language[];
  readonly currentId: LanguageId | undefined;
  readonly id: string;
  readonly onOpenSettings: (id: LanguageId) => void;
  readonly onPick: (id: LanguageId) => void;
}): JSX.Element => {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const menu = menuRef.current;
    if (menu === null) {
      return;
    }
    const options = optionButtons(menu);
    (
      options.find((option) => option.getAttribute("aria-selected") === "true") ?? options[0]
    )?.focus();
  }, []);

  return (
    <div
      aria-label="Языки программирования"
      className="pop bj-lang-menu absolute top-[38px] -left-2 z-20 w-[268px] max-w-[calc(100vw-2rem)] rounded-[10px] border border-rule bg-card p-1 shadow-[0_8px_24px_rgb(0_0_0/0.14)]"
      id={id}
      onKeyDown={moveOptionFocus}
      ref={menuRef}
      role="listbox"
    >
      {languages.map((item) => (
        <LangOptionRow
          isSelected={item.id === currentId}
          item={item}
          key={item.id}
          onOpenSettings={onOpenSettings}
          onPick={onPick}
          {...(compileOptions !== undefined && { compileOptions })}
        />
      ))}
    </div>
  );
};

const useLangMenu = (isDisabled: boolean, languageCount: number) => {
  const isUnavailable = isDisabled || languageCount === 0;
  const [isOpen, setIsOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  if (isUnavailable && isOpen) {
    setIsOpen(false);
  }

  useDropdownDismiss(isOpen, boxRef, () => {
    setIsOpen(false);
  });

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
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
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
    openWithKeyboard,
    setIsOpen,
    triggerRef,
  };
};

/** Dropdown language selector sourced strictly from the problem's allowed languages. */
export const LangPicker = ({
  compileOptions,
  disabled = false,
  languages,
  onChange,
  value,
}: LangPickerProps): JSX.Element => {
  const {
    boxRef,
    closeAndFocus,
    dismissOnBlur,
    dismissWithKeyboard,
    isOpen,
    isUnavailable,
    openWithKeyboard,
    setIsOpen,
    triggerRef,
  } = useLangMenu(disabled, languages.length);
  const current = languages.find((item) => item.id === value) ?? languages[0] ?? EMPTY_LANGUAGE;
  const currentDisplay = formatLangDisplay(current);
  const listId = useId();
  const [modalLangId, setModalLangId] = useState<LanguageId | null>(null);

  return (
    <div className="relative" onBlur={dismissOnBlur} onKeyDown={dismissWithKeyboard} ref={boxRef}>
      <button
        aria-controls={isOpen ? listId : undefined}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-label={`Язык: ${currentDisplay.label}`}
        className={`bj-press hit-44 relative -ml-2 flex h-8 items-center gap-1.5 rounded-md border-0 px-2 text-footnote not-disabled:hover:bg-wash disabled:opacity-50 ${isOpen ? "bg-wash" : "bg-transparent"}`}
        disabled={isUnavailable}
        onClick={() => {
          setIsOpen((prev) => !prev);
        }}
        onKeyDown={openWithKeyboard}
        ref={triggerRef}
        title={currentDisplay.detail ?? current.name}
        type="button"
      >
        <span className="font-semibold text-ink">{currentDisplay.label}</span>
        <ChevronDown
          className={`text-faint transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
          size={14}
        />
      </button>
      {isOpen && (
        <LangOptionsMenu
          currentId={current.id}
          id={listId}
          languages={languages}
          onOpenSettings={(id) => {
            setIsOpen(false);
            setModalLangId(id);
          }}
          onPick={(id) => {
            onChange(id);
            closeAndFocus();
          }}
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
