import { type JSX, type RefObject, useEffect, useRef, useState } from "react";

import type { Language, LanguageId } from "@better-judge/contract";

import { Check, ChevronDown } from "../../kit/primitives/icons.tsx";

export type LangPickerProps = {
  readonly languages: readonly Language[];
  readonly value?: LanguageId;
  readonly onChange: (id: LanguageId) => void;
  readonly disabled?: boolean;
};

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
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [boxRef, isOpen, onClose]);
};

const LangOptionsMenu = ({
  currentId,
  languages,
  onPick,
}: {
  readonly languages: readonly Language[];
  readonly currentId?: LanguageId;
  readonly onPick: (id: LanguageId) => void;
}): JSX.Element => (
  <div
    className="bj-pop absolute top-[38px] -left-2 z-20 w-[260px] rounded-[10px] border border-rule bg-card p-1 shadow-lg"
    role="listbox"
  >
    {languages.map((item) => {
      const isSelected = item.id === currentId;
      return (
        <button
          aria-selected={isSelected}
          className={`bj-press grid h-9 w-full grid-cols-[16px_auto_1fr] items-center gap-2 rounded-md border-0 px-2 text-left text-footnote ${isSelected ? "bg-wash" : "not-disabled:hover:bg-wash bg-transparent"}`}
          key={item.id}
          onClick={() => {
            onPick(item.id);
          }}
          role="option"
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

/** Dropdown language selector sourced strictly from the problem's allowed languages. */
export const LangPicker = ({
  disabled = false,
  languages,
  onChange,
  value,
}: LangPickerProps): JSX.Element => {
  const [isOpen, setIsOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useDropdownDismiss(isOpen, boxRef, () => {
    setIsOpen(false);
  });

  const current = languages.find((item) => item.id === value) ?? languages[0];

  return (
    <div className="relative" ref={boxRef}>
      <button
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-label="Язык"
        className={`not-disabled:hover:bg-wash bj-press hit-44 relative -ml-2 flex h-8 items-center gap-1.5 rounded-md border-0 px-2 text-footnote disabled:opacity-50 ${isOpen ? "bg-wash" : "bg-transparent"}`}
        disabled={disabled || languages.length === 0}
        onClick={() => {
          setIsOpen((prev) => !prev);
        }}
        title={current?.name}
        type="button"
      >
        <span className="font-semibold text-ink">{current?.shortName ?? "Язык не задан"}</span>
        <ChevronDown
          className={`text-faint transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
          size={14}
        />
      </button>
      {isOpen && languages.length > 0 && (
        <LangOptionsMenu
          languages={languages}
          onPick={(id) => {
            onChange(id);
            setIsOpen(false);
          }}
          {...(current !== undefined && { currentId: current.id })}
        />
      )}
    </div>
  );
};
