import {
  type JSX,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

export type TabOption<T extends string> = {
  readonly id: T;
  readonly label: ReactNode;
};

export type TabsProps<T extends string> = {
  readonly tabs: readonly TabOption<T>[];
  readonly value: T;
  readonly onChange: (id: T) => void;
  readonly idPrefix?: string;
  readonly className?: string;
};

const moveFocus = (list: HTMLDivElement | null): void => {
  requestAnimationFrame(() => {
    list?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  });
};

/** Slides the marker under the selected tab and keeps it there once the fonts have loaded. */
const useTabIndicator = (
  listRef: RefObject<HTMLDivElement | null>,
  { tabs, value }: { readonly tabs: readonly unknown[]; readonly value: string },
): { readonly indicatorRef: RefObject<HTMLSpanElement | null>; readonly isReady: boolean } => {
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const [isReady, setIsReady] = useState(false);

  useLayoutEffect(() => {
    const place = (): void => {
      const active = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]') ?? null;
      const indicator = indicatorRef.current;
      if (indicator === null) {
        return;
      }
      indicator.style.translate = `${active?.offsetLeft ?? 0}px 0`;
      indicator.style.width = `${active?.offsetWidth ?? 0}px`;
    };
    place();
    const state = { isCancelled: false };
    void (async () => {
      if ("fonts" in document) {
        await document.fonts.ready;
      }
      if (!state.isCancelled) {
        place();
      }
    })();
    const rafId = requestAnimationFrame(() => {
      setIsReady(true);
    });
    return () => {
      state.isCancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [listRef, tabs, value]);

  return { indicatorRef, isReady };
};

export const Tabs = <T extends string>({
  className = "",
  idPrefix,
  onChange,
  tabs,
  value,
}: TabsProps<T>): JSX.Element => {
  const listRef = useRef<HTMLDivElement>(null);
  const { indicatorRef, isReady: ready } = useTabIndicator(listRef, { tabs, value });

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") {
      return;
    }
    const index = tabs.findIndex((tab) => tab.id === value);
    const delta = event.key === "ArrowRight" ? 1 : tabs.length - 1;
    const next = index === -1 ? undefined : tabs[(index + delta) % tabs.length];
    if (next === undefined) {
      return;
    }
    event.preventDefault();
    onChange(next.id);
    moveFocus(listRef.current);
  };

  return (
    <div
      className={`relative flex h-11 flex-none items-stretch gap-5 border-b border-rule px-5 ${className}`.trim()}
      ref={listRef}
      role="tablist"
    >
      {tabs.map((tab) => {
        const isSelected = tab.id === value;
        return (
          <button
            aria-controls={idPrefix === undefined ? undefined : `${idPrefix}-panel-${tab.id}`}
            aria-selected={isSelected}
            className={`border-0 bg-transparent p-0 text-[14px] font-semibold hover:text-ink ${isSelected ? "text-ink" : "text-muted"}`}
            id={idPrefix === undefined ? undefined : `${idPrefix}-tab-${tab.id}`}
            key={tab.id}
            onClick={() => {
              onChange(tab.id);
            }}
            onKeyDown={handleKeyDown}
            role="tab"
            tabIndex={isSelected ? 0 : -1}
            type="button"
          >
            {tab.label}
          </button>
        );
      })}
      <span
        aria-hidden="true"
        className="bj-tind"
        ref={indicatorRef}
        style={ready ? undefined : { transition: "none" }}
      />
    </div>
  );
};
