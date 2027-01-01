import {
  type JSX,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import { createPortal } from "react-dom";

import type { Language, LanguageId } from "@better-judge/contract";

import { useMessages } from "../../i18n/messages.ts";
import { FadingText } from "../../kit/display/fading-text.tsx";
import { Check } from "../../kit/primitives/icons.tsx";
import { GearIcon, type LangCompileOptionsConfig } from "./compiler-args-modal.tsx";
import { formatLangDisplay, hasLocalCompileFlags } from "./compiler-settings.ts";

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

const useFloatingMenuPosition = (
  triggerRef: RefObject<HTMLButtonElement | null>,
): { readonly left: number; readonly top: number; readonly maxH: number } => {
  const [pos, setPos] = useState({ left: 8, top: 48, maxH: 320 });

  useLayoutEffect(() => {
    const update = (): void => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (rect === undefined) {
        return;
      }
      const left = Math.max(8, Math.min(rect.left - 8, window.innerWidth - 276));
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const top = rect.bottom + 6;
      setPos({ left, top, maxH: Math.max(140, Math.min(360, spaceBelow)) });
    };
    update();
    // eslint-disable-next-line unicorn/prefer-observer-apis -- Fixed portal menu tracks trigger viewport coordinates across window resize and ancestor scroll.
    window.addEventListener("resize", update);
    // eslint-disable-next-line unicorn/prefer-observer-apis -- Fixed portal menu tracks trigger viewport coordinates across window resize and ancestor scroll.
    window.addEventListener("scroll", update, { capture: true });
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [triggerRef]);

  return pos;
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
  const m = useMessages();
  const display = formatLangDisplay(item);
  const canConfigure = compileOptions !== undefined && hasLocalCompileFlags(item);

  return (
    <div className="bj-lang-option flex items-center gap-0.5 rounded-md">
      <button
        aria-selected={isSelected}
        className="bj-press grid h-9 min-w-0 flex-1 grid-cols-[16px_auto_minmax(0,1fr)] items-center gap-2 rounded-md border-0 bg-transparent px-2 text-left text-footnote"
        onClick={() => {
          onPick(item.id);
        }}
        role="option"
        tabIndex={-1}
        type="button"
      >
        <Check className={isSelected ? "text-ink" : "opacity-0"} size={14} />
        <span className="font-semibold whitespace-nowrap text-ink">{display.label}</span>
        <span className="min-w-0 text-right text-muted">
          <FadingText className="min-w-0" title={display.detail}>
            {display.detail ?? ""}
          </FadingText>
        </span>
      </button>
      {canConfigure && (
        <button
          aria-label={m.argsFor(display.label)}
          className="bj-press relative mr-1 inline-flex size-7 flex-none items-center justify-center rounded-sm border-0 bg-transparent text-faint hover:bg-wash2 hover:text-ink"
          onClick={() => {
            onOpenSettings(item.id);
          }}
          title={m.localArgs}
          type="button"
        >
          <GearIcon size={13} />
        </button>
      )}
    </div>
  );
};

export const LangOptionsMenu = ({
  compileOptions,
  currentId,
  id,
  languages,
  menuRef,
  onDismiss,
  onOpenSettings,
  onPick,
  triggerRef,
}: {
  readonly compileOptions?: LangCompileOptionsConfig;
  readonly languages: readonly Language[];
  readonly currentId: LanguageId | undefined;
  readonly id: string;
  readonly menuRef: RefObject<HTMLDivElement | null>;
  readonly onDismiss: () => void;
  readonly onOpenSettings: (id: LanguageId) => void;
  readonly onPick: (id: LanguageId) => void;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
}): JSX.Element => {
  const m = useMessages();
  const pos = useFloatingMenuPosition(triggerRef);

  useEffect(() => {
    const menu = menuRef.current;
    if (menu === null) {
      return;
    }
    const options = optionButtons(menu);
    (
      options.find((option) => option.getAttribute("aria-selected") === "true") ?? options[0]
    )?.focus();
  }, [menuRef]);

  const content = (
    <div
      aria-label={m.languages}
      className="bj-lang-menu fixed z-50 w-[268px] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-[10px] border border-rule bg-card p-1 shadow-[0_8px_24px_rgb(0_0_0/0.14)]"
      id={id}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onDismiss();
          return;
        }
        moveOptionFocus(event);
      }}
      ref={menuRef}
      role="listbox"
      style={{ left: pos.left, top: pos.top, maxHeight: pos.maxH }}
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
  return typeof document === "undefined" ? content : createPortal(content, document.body);
};
