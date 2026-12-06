import {
  type JSX,
  type KeyboardEvent,
  type ReactNode,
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

export const Tabs = <T extends string>({
  className = "",
  idPrefix,
  onChange,
  tabs,
  value,
}: TabsProps<T>): JSX.Element => {
  const listRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const place = (): void => {
      const active = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
      const indicator = indicatorRef.current;
      if (active === null || active === undefined || indicator === null) {
        return;
      }
      indicator.style.translate = `${active.offsetLeft}px 0`;
      indicator.style.width = `${active.offsetWidth}px`;
    };
    place();
    const rafId = requestAnimationFrame(() => {
      setReady(true);
    });
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [tabs.length, value]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") {
      return;
    }
    const index = tabs.findIndex((tab) => tab.id === value);
    if (index === -1 || tabs.length === 0) {
      return;
    }
    const delta = event.key === "ArrowRight" ? 1 : tabs.length - 1;
    const next = tabs[(index + delta) % tabs.length];
    if (next === undefined) {
      return;
    }
    onChange(next.id);
    moveFocus(listRef.current);
  };

  return (
    <div
      className={`relative flex min-h-11 flex-none items-stretch gap-5 border-b border-rule px-5 ${className}`.trim()}
      ref={listRef}
      role="tablist"
    >
      {tabs.map((tab) => {
        const isSelected = tab.id === value;
        return (
          <button
            aria-controls={idPrefix === undefined ? undefined : `${idPrefix}-panel-${tab.id}`}
            aria-selected={isSelected}
            className={`border-0 bg-transparent p-0 text-footnote font-semibold not-disabled:hover:text-ink ${isSelected ? "text-ink" : "text-muted"}`}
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
