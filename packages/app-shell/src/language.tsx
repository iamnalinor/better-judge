import {
  createContext,
  type ReactNode,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import type { Locale } from "@better-judge/contract";

import { Check, MessagesContext, ru, useMessages } from "@better-judge/ui";
import { en } from "@better-judge/ui/english";

type ChangeLanguage = (locale: Locale) => void;
const SelectionContext = createContext<ChangeLanguage | undefined>(undefined);

export const LanguageProvider = ({
  children,
  locale,
  onChange,
}: {
  readonly children: ReactNode;
  readonly locale: Locale;
  readonly onChange: ChangeLanguage;
}) => {
  useLayoutEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return (
    <SelectionContext value={onChange}>
      <MessagesContext value={locale === "ru" ? ru : en}>{children}</MessagesContext>
    </SelectionContext>
  );
};

const names = { en: "English", ru: "Русский" };
const languages = ["en", "ru"] as const;

const LanguageMenu = ({
  label,
  id,
  select,
  close,
}: {
  readonly label: string;
  readonly id: string;
  readonly select: ChangeLanguage;
  readonly close: () => void;
}) => {
  const { locale } = useMessages();
  return (
    <div
      aria-label={label}
      className="absolute top-full right-0 z-50 mt-2 w-44 rounded-xl border border-rule bg-card p-1 text-left shadow-lg"
      id={id}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
          return;
        }
        const items = event.currentTarget.querySelectorAll("button");
        if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
          return;
        }
        event.preventDefault();
        const isFirst =
          event.key === "Home" || (event.key !== "End" && items.item(0) !== document.activeElement);
        items[isFirst ? 0 : 1]?.focus();
      }}
      role="menu"
    >
      {languages.map((value) => (
        <button
          aria-checked={value === locale}
          className="flex min-h-11 w-full cursor-pointer items-center justify-between rounded-lg border-0 bg-transparent px-3 py-1.5 text-left text-ink hover:bg-wash focus-visible:bg-wash focus-visible:outline-def"
          key={value}
          onClick={() => {
            select(value);
            close();
          }}
          role="menuitemradio"
          tabIndex={-1}
          type="button"
        >
          <span className="flex flex-col">
            <span className="text-subhead font-semibold" lang={value}>
              {names[value]}
            </span>{" "}
            {value !== locale && (
              <span className="text-caption text-muted">
                {locale === "ru" ? "Английский" : "Russian"}
              </span>
            )}
          </span>
          {value === locale && <Check size={16} />}
        </button>
      ))}
    </div>
  );
};

export const LanguageSwitcher = () => {
  const select = useContext(SelectionContext);
  const { locale } = useMessages();
  const label = locale === "ru" ? "Язык интерфейса: Русский" : "Interface language: English";
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };
  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    const node = containerRef.current;
    node?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    const outside = (event: Event) => {
      if (event.target instanceof Node && node?.contains(event.target) !== true) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", outside, { capture: true });
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);
  if (select === undefined) {
    return null;
  }
  return (
    <div className="relative flex-none" ref={containerRef}>
      <button
        aria-controls={open ? id : undefined}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={label}
        className="hov press hit-44 relative flex size-10 cursor-pointer items-center justify-center rounded-lg border border-rule bg-card text-ink"
        onClick={() => {
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (!(event.key === "ArrowDown" || event.key === "ArrowUp")) {
            return;
          }

          event.preventDefault();
          setOpen(true);
        }}
        ref={triggerRef}
        title={label}
        type="button"
      >
        <svg
          aria-hidden="true"
          fill="none"
          height="19"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="1.7"
          viewBox="0 0 24 24"
          width="19"
        >
          <circle cx="12" cy="12" r="9.25" />
          <ellipse cx="12" cy="12" rx="4" ry="9.25" />
          <path d="M3 12h18" />
        </svg>
      </button>
      {open && <LanguageMenu close={close} id={id} label={label} select={select} />}
    </div>
  );
};
