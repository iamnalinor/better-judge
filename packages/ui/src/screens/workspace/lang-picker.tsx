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

export type LangPickerProps = {
  readonly languages: readonly Language[];
  readonly value?: LanguageId;
  readonly onChange: (id: LanguageId) => void;
  readonly disabled?: boolean;
};

const EMPTY_LANGUAGE = { shortName: "Язык не задан", name: undefined, id: undefined };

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
  ...menu.querySelectorAll<HTMLButtonElement>(':scope > [role="option"]'),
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

const LangOptionsMenu = ({
  currentId,
  id,
  languages,
  onPick,
}: {
  readonly languages: readonly Language[];
  readonly currentId: LanguageId | undefined;
  readonly id: string;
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
      className="bj-pop absolute top-[38px] -left-2 z-20 w-[260px] rounded-[10px] border border-rule bg-card p-1 shadow-lg"
      data-open=""
      id={id}
      onKeyDown={moveOptionFocus}
      ref={menuRef}
      role="listbox"
    >
      {languages.map((item) => {
        const isSelected = item.id === currentId;
        return (
          <button
            aria-selected={isSelected}
            className={`bj-press grid h-9 w-full grid-cols-[16px_auto_1fr] items-center gap-2 rounded-md border-0 px-2 text-left text-footnote ${isSelected ? "bg-wash" : "bg-transparent not-disabled:hover:bg-wash"}`}
            key={item.id}
            onClick={() => {
              onPick(item.id);
            }}
            role="option"
            tabIndex={-1}
            type="button"
          >
            <Check className={isSelected ? "text-ink" : "opacity-0"} size={14} />
            <span className="font-semibold whitespace-nowrap text-ink">{item.shortName}</span>
            <span className="truncate text-right text-muted">{item.name}</span>
          </button>
        );
      })}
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
  disabled = false,
  languages,
  onChange,
  value,
}: LangPickerProps): JSX.Element => {
  const {
    boxRef,
    closeAndFocus,
    dismissWithKeyboard,
    dismissOnBlur,
    isOpen,
    isUnavailable,
    openWithKeyboard,
    setIsOpen,
    triggerRef,
  } = useLangMenu(disabled, languages.length);
  const current = languages.find((item) => item.id === value) ?? languages[0] ?? EMPTY_LANGUAGE;
  const currentLabel = current.shortName;
  const listId = useId();

  return (
    <div className="relative" onBlur={dismissOnBlur} onKeyDown={dismissWithKeyboard} ref={boxRef}>
      <button
        aria-controls={isOpen ? listId : undefined}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-label={`Язык: ${currentLabel}`}
        className={`bj-press hit-44 relative -ml-2 flex h-8 items-center gap-1.5 rounded-md border-0 px-2 text-footnote not-disabled:hover:bg-wash disabled:opacity-50 ${isOpen ? "bg-wash" : "bg-transparent"}`}
        disabled={isUnavailable}
        onClick={() => {
          setIsOpen((prev) => !prev);
        }}
        onKeyDown={openWithKeyboard}
        ref={triggerRef}
        title={current.name}
        type="button"
      >
        <span className="font-semibold text-ink">{currentLabel}</span>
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
          onPick={(id) => {
            onChange(id);
            closeAndFocus();
          }}
        />
      )}
    </div>
  );
};
