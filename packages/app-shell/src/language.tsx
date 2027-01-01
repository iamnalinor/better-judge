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
  close,
  dismiss,
  id,
  label,
  open,
  select,
}: {
  readonly close: () => void;
  readonly dismiss: () => void;
  readonly id: string;
  readonly label: string;
  readonly open: boolean;
  readonly select: ChangeLanguage;
}) => {
  const { locale } = useMessages();
  return (
    <div
      aria-label={label}
      className="pop absolute top-full right-0 z-50 mt-2 w-40 rounded-[10px] border border-rule bg-card p-1 text-left shadow-[0_8px_24px_rgb(0_0_0/0.14)] [--origin:top_right]"
      hidden={!open}
      id={id}
      onKeyDown={(event) => {
        if (event.key === "Tab") {
          dismiss();
          return;
        }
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
          className="flex min-h-10 w-full cursor-pointer items-center justify-between rounded-lg border-0 bg-transparent px-3 py-1.5 text-left text-subhead font-semibold text-ink transition-colors duration-100 hover:bg-wash focus-visible:bg-wash focus-visible:outline-def"
          key={value}
          lang={value}
          onClick={() => {
            select(value);
            close();
          }}
          role="menuitemradio"
          tabIndex={-1}
          type="button"
        >
          <span>{names[value]}</span>
          {value === locale && <Check size={16} />}
        </button>
      ))}
    </div>
  );
};

const useLanguageMenuDismiss = (
  isOpen: boolean,
  refs: {
    readonly container: React.RefObject<HTMLDivElement | null>;
    readonly trigger: React.RefObject<HTMLButtonElement | null>;
  },
  setOpen: (isNextOpen: boolean) => void,
) => {
  useLayoutEffect(() => {
    if (!isOpen) {
      return;
    }
    const node = refs.container.current;
    node?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    const outsidePointer = (event: Event) => {
      if (event.target instanceof Node && node?.contains(event.target) !== true) {
        setOpen(false);
      }
    };
    const outsideFocus = (event: Event) => {
      if (
        event.target instanceof Node &&
        (refs.trigger.current?.contains(event.target) === true ||
          node?.contains(event.target) !== true)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", outsidePointer, { capture: true });
    document.addEventListener("focusin", outsideFocus);
    return () => {
      document.removeEventListener("pointerdown", outsidePointer, true);
      document.removeEventListener("focusin", outsideFocus);
    };
  }, [isOpen, refs.container, refs.trigger, setOpen]);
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
  useLanguageMenuDismiss(open, { container: containerRef, trigger: triggerRef }, setOpen);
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
        title={open ? undefined : label}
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
      <LanguageMenu
        close={close}
        dismiss={() => {
          setOpen(false);
        }}
        id={id}
        label={label}
        open={open}
        select={select}
      />
    </div>
  );
};
