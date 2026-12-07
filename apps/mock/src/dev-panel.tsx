import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { Tip } from "@better-judge/ui";

import { DevPanelContent } from "./dev-panel-content.tsx";
import { countActiveTweaks, type DevTweaksStore } from "./dev-tweaks.ts";

const POSITION_STORAGE_KEY = "bj-dev-panel-pos";

type PanelPosition = {
  readonly right: number;
  readonly bottom: number;
};

const DEFAULT_POSITION: PanelPosition = { right: 16, bottom: 16 };

const readSavedPosition = (): PanelPosition => {
  try {
    const raw = globalThis.localStorage.getItem(POSITION_STORAGE_KEY);
    if (raw === null) {
      return DEFAULT_POSITION;
    }
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "right" in parsed &&
      "bottom" in parsed &&
      typeof parsed.right === "number" &&
      typeof parsed.bottom === "number"
    ) {
      return { right: parsed.right, bottom: parsed.bottom };
    }
  } catch {
    // Ignore malformed saved coordinates.
  }
  return DEFAULT_POSITION;
};

const clampPosition = (pos: PanelPosition): PanelPosition => {
  const maxRight = Math.max(16, globalThis.innerWidth - 130);
  const maxBottom = Math.max(16, globalThis.innerHeight - 60);
  return {
    right: Math.min(Math.max(12, pos.right), maxRight),
    bottom: Math.min(Math.max(12, pos.bottom), maxBottom),
  };
};

const measureDockLift = (): number => {
  const dock = document.querySelector("[data-dock]");
  return dock === null ? 0 : Math.ceil(dock.getBoundingClientRect().height) + 12;
};

const useDockLift = (): number => {
  const [dockLift, setDockLift] = useState(0);

  useEffect(() => {
    const syncDock = (): void => {
      setDockLift(measureDockLift());
    };
    const rafId = globalThis.requestAnimationFrame(syncDock);
    const observer = new MutationObserver(syncDock);
    observer.observe(document.body, { childList: true, subtree: true });
    globalThis.addEventListener("resize", syncDock);
    return () => {
      globalThis.cancelAnimationFrame(rafId);
      observer.disconnect();
      globalThis.removeEventListener("resize", syncDock);
    };
  }, []);

  return dockLift;
};

const usePanelDrag = (onToggleOpen: () => void) => {
  type DragState = null | { readonly x: number; readonly y: number; readonly moved: boolean };
  const [pos, setPos] = useState<PanelPosition>(readSavedPosition);
  const dragRef = useRef<DragState>(null);

  return {
    pos,
    onClick: () => {
      if (dragRef.current?.moved === true) {
        return;
      }
      onToggleOpen();
    },
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      dragRef.current = { x: event.clientX, y: event.clientY, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: React.PointerEvent<HTMLButtonElement>) => {
      const drag = dragRef.current;
      if (drag === null) {
        return;
      }
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) {
        return;
      }
      dragRef.current = { x: event.clientX, y: event.clientY, moved: true };
      setPos((prev) => clampPosition({ right: prev.right - dx, bottom: prev.bottom - dy }));
    },
    onPointerUp: () => {
      if (dragRef.current?.moved === true) {
        try {
          globalThis.localStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify(pos));
        } catch {
          // Ignore storage errors.
        }
      }
      globalThis.setTimeout(() => {
        dragRef.current = null;
      }, 0);
    },
  };
};

const SlidersIcon = () => (
  <svg
    aria-hidden="true"
    fill="none"
    height={14}
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth={1.75}
    viewBox="0 0 24 24"
    width={14}
  >
    <line x1={4} x2={4} y1={21} y2={14} />
    <line x1={4} x2={4} y1={10} y2={3} />
    <line x1={12} x2={12} y1={21} y2={12} />
    <line x1={12} x2={12} y1={8} y2={3} />
    <line x1={20} x2={20} y1={21} y2={16} />
    <line x1={20} x2={20} y1={12} y2={3} />
    <line x1={1} x2={7} y1={14} y2={14} />
    <line x1={9} x2={15} y1={8} y2={8} />
    <line x1={17} x2={23} y1={16} y2={16} />
  </svg>
);

export type DevPanelProps = {
  readonly store: DevTweaksStore;
};

/** Floating draggable developer panel controlling live mock faults, capabilities, and runner modes. */
export const DevPanel = ({ store }: DevPanelProps) => {
  const tweaks = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [isOpen, setIsOpen] = useState(false);
  const dockLift = useDockLift();
  const drag = usePanelDrag(() => {
    setIsOpen((prev) => !prev);
  });

  const activeCount = countActiveTweaks(tweaks);
  const effectiveBottom = Math.max(drag.pos.bottom, dockLift);

  return (
    <div
      className="fixed z-50 flex flex-col items-end"
      style={{ right: drag.pos.right, bottom: effectiveBottom }}
    >
      {isOpen ? (
        <DevPanelContent
          onClose={() => {
            setIsOpen(false);
          }}
          store={store}
          tweaks={tweaks}
        />
      ) : null}
      <Tip label="Переключатели сценариев стенда (перетаскивается)">
        <button
          aria-expanded={isOpen}
          className="bj-press flex cursor-grab items-center gap-2 rounded-full border border-rule bg-card px-3.5 py-2 text-caption font-semibold text-ink shadow-md active:cursor-grabbing"
          onClick={drag.onClick}
          onPointerDown={drag.onPointerDown}
          onPointerMove={drag.onPointerMove}
          onPointerUp={drag.onPointerUp}
          type="button"
        >
          <SlidersIcon />
          <span>Твики</span>
          {activeCount > 0 ? (
            <span className="inline-flex size-4 items-center justify-center rounded-full bg-def text-[10px] font-bold text-paper">
              {activeCount}
            </span>
          ) : null}
        </button>
      </Tip>
    </div>
  );
};
