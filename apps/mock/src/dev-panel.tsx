import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { Sliders, X } from "@better-judge/ui";

import type { DevTweaksStore } from "./dev-tweaks.ts";

import { DevPanelContent } from "./dev-panel-content.tsx";

const PANEL_KEY = "bj-dev-panel-open";
const PANEL_POS_KEY = "bj-dev-panel-position";
type Pos = { x: number; y: number };
type Size = { readonly w: number; readonly h: number };

const clampPos = (x: number, y: number, { w, h }: Size): Pos => ({
  x: Math.max(8, Math.min(x, Math.max(8, window.innerWidth - w - 8))),
  y: Math.max(8, Math.min(y, Math.max(8, window.innerHeight - h - 8))),
});

const useDockLift = (): number => {
  const [dockLift, setDockLift] = useState(0);
  useEffect(() => {
    const sync = () => {
      const dock = document.querySelector("[data-dock]");
      setDockLift(dock === null ? 0 : Math.ceil(dock.getBoundingClientRect().height) + 12);
    };
    const frame = requestAnimationFrame(sync);
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    const resize = new ResizeObserver(sync);
    resize.observe(document.documentElement);
    return () => {
      observer.disconnect();
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  return dockLift;
};

const isPanelInitiallyOpen = (): boolean => {
  try {
    const v = localStorage.getItem(PANEL_KEY);
    // Open by default, except on phones where it would cover the page.
    return v === null ? matchMedia("(min-width: 768px)").matches : v === "1";
  } catch {
    return true;
  }
};

const readPanelPosition = (): null | Pos => {
  try {
    const raw = localStorage.getItem(PANEL_POS_KEY);
    if (raw === null) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<Pos>;
    if (typeof parsed.x === "number" && typeof parsed.y === "number") {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {
    /* ignore */
  }
  return null;
};

const useClampedPosition = (
  state: { readonly isOpen: boolean; readonly pos: null | Pos },
  panelRef: RefObject<HTMLElement | null>,
  savePos: (next: Pos) => void,
): void => {
  const { isOpen, pos } = state;
  useEffect(() => {
    if (!isOpen || pos === null) {
      return;
    }
    const onResize = () => {
      const el = panelRef.current;
      if (el === null) {
        return;
      }
      const clamped = clampPos(pos.x, pos.y, { w: el.offsetWidth, h: el.offsetHeight });
      if (clamped.x !== pos.x || clamped.y !== pos.y) {
        savePos(clamped);
      }
    };
    onResize();
    const observer = new ResizeObserver(onResize);
    observer.observe(document.documentElement);
    const panel = panelRef.current;
    if (panel !== null) {
      observer.observe(panel);
    }
    return () => {
      observer.disconnect();
    };
  }, [isOpen, panelRef, pos, savePos]);
};

const useDevPanel = () => {
  const [open, setOpen] = useState(isPanelInitiallyOpen);
  const [pos, setPos] = useState(readPanelPosition);
  const panelRef = useRef<HTMLElement>(null);
  const dragRef = useRef<null | { dx: number; dy: number; w: number; h: number }>(null);
  const [dragging, setDragging] = useState(false);
  const savePos = useCallback((next: null | Pos) => {
    setPos(next);
    try {
      if (next === null) {
        localStorage.removeItem(PANEL_POS_KEY);
      } else {
        localStorage.setItem(PANEL_POS_KEY, JSON.stringify(next));
      }
    } catch {
      /* ignore */
    }
  }, []);

  useClampedPosition({ isOpen: open, pos }, panelRef, savePos);

  const toggle = (isOpen: boolean) => {
    setOpen(isOpen);
    try {
      localStorage.setItem(PANEL_KEY, isOpen ? "1" : "0");
    } catch {
      /* ignore */
    }
  };

  const onDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target instanceof Element && e.target.closest("button") !== null)) {
      return;
    }
    const el = panelRef.current;
    if (el === null) {
      return;
    }
    const rect = el.getBoundingClientRect();
    dragRef.current = {
      dx: e.clientX - rect.left,
      dy: e.clientY - rect.top,
      w: rect.width,
      h: rect.height,
    };
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (d === null) {
      return;
    }
    setPos(clampPos(e.clientX - d.dx, e.clientY - d.dy, d));
  };
  const onDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (d === null) {
      return;
    }
    dragRef.current = null;
    setDragging(false);
    const next = clampPos(e.clientX - d.dx, e.clientY - d.dy, d);
    savePos(next);
  };

  return { open, toggle, panelRef, pos, dragging, savePos, onDragStart, onDragMove, onDragEnd };
};

export const DevPanel = ({ store }: { readonly store: DevTweaksStore }) => {
  const tweaks = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const dockLift = useDockLift();
  const { open, toggle, panelRef, pos, dragging, savePos, onDragStart, onDragMove, onDragEnd } =
    useDevPanel();
  // The button always stays: it opens and closes the panel, which can be dragged anywhere.
  return (
    <div style={{ ["--bj-dock-lift" as string]: `${dockLift}px` }}>
      <button
        aria-expanded={open}
        className={`bj-press fixed bottom-[max(1rem,var(--bj-dock-lift,0px))] left-4 z-40 flex h-10 items-center gap-2 rounded-lg border px-3 text-footnote font-semibold shadow-[0_2px_8px_rgb(0_0_0/0.06)] hover:opacity-90 ${open ? "border-ink bg-ink text-paper" : "border-rule bg-card text-muted"}`}
        onClick={() => {
          toggle(!open);
        }}
        title="Состояния прототипа"
        type="button"
      >
        <Sliders size={15} />
        Твики
      </button>
      {open && (
        <aside
          aria-label="Твики прототипа"
          className={`bj-fade-in fixed z-40 flex max-h-[calc(100dvh-140px)] w-[min(300px,calc(100vw-32px))] flex-col overflow-hidden rounded-xl border border-rule bg-card text-ink shadow-[0_12px_32px_rgb(0_0_0/0.14)] ${pos === null ? "bottom-[max(4rem,calc(var(--bj-dock-lift,0px)+3rem))] left-4" : ""}`}
          ref={panelRef}
          style={
            pos === null
              ? { ["--origin" as string]: "bottom left" }
              : { left: pos.x, top: pos.y, bottom: "auto", ["--origin" as string]: "top left" }
          }
        >
          <div
            className={`flex flex-none touch-none items-center justify-between border-b border-rule px-3.5 py-2 select-none ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
            onDoubleClick={() => {
              savePos(null);
            }}
            onPointerCancel={onDragEnd}
            onPointerDown={onDragStart}
            onPointerMove={onDragMove}
            onPointerUp={onDragEnd}
            title="Перетащить панель (двойной клик — вернуть на место)"
          >
            <span className="flex items-center gap-1.5 text-caption font-semibold text-muted">
              <Sliders size={13} />
              Твики
            </span>
            <button
              aria-label="Закрыть твики"
              className="bj-press -mr-1.5 flex size-6 items-center justify-center rounded-md border-0 bg-transparent text-muted hover:text-ink"
              onClick={() => {
                toggle(false);
              }}
              type="button"
            >
              <X size={11} />
            </button>
          </div>
          <DevPanelContent store={store} tweaks={tweaks} />
        </aside>
      )}
    </div>
  );
};
