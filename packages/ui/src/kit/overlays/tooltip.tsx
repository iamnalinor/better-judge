import {
  type JSX,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

type TipTriggerProps = { readonly "aria-describedby": string | undefined };

export type TipProps = (
  | {
      /** Pass the provided description props to one focusable trigger. */
      readonly renderTrigger: (props: TipTriggerProps) => ReactNode;
      readonly children?: never;
    }
  | { readonly children: ReactNode; readonly renderTrigger?: never }
) & {
  readonly label: null | string;
  readonly className?: string;
  readonly inDock?: boolean;
};

const tipPosition = (host: HTMLElement, note: HTMLElement, inDock: boolean | undefined) => {
  const rect = host.getBoundingClientRect();
  const { clientHeight, clientWidth } = document.documentElement;
  const gap = 8;
  const maxLeft = clientWidth - note.offsetWidth - gap;
  const x = Math.max(gap, Math.min(rect.left + (rect.width - note.offsetWidth) / 2, maxLeft));

  if (inDock === true) {
    const bottom = host.firstElementChild?.getBoundingClientRect().bottom ?? rect.bottom;
    return { x, y: bottom + gap, reserved: note.offsetHeight + gap };
  }
  const below = rect.bottom + gap;
  const maxTop = clientHeight - note.offsetHeight - gap;
  const above = rect.top - note.offsetHeight - gap;
  const y = below <= maxTop ? below : Math.max(gap, Math.min(above, maxTop));
  return { x, y, reserved: 0 };
};

const useTipPosition = (
  { inDock, isOpen }: { readonly inDock: boolean | undefined; readonly isOpen: boolean },
  hostRef: RefObject<HTMLSpanElement | null>,
  noteRef: RefObject<HTMLSpanElement | null>,
) => {
  const [pos, setPos] = useState({ x: -9999, y: -9999, reserved: 0 });

  useLayoutEffect(() => {
    if (!isOpen) {
      return;
    }
    const place = (): void => {
      const host = hostRef.current;
      const note = noteRef.current;
      if (host !== null && note !== null) {
        setPos(tipPosition(host, note, inDock));
      }
    };
    place();
    globalThis.addEventListener("scroll", place, { capture: true });
    globalThis.addEventListener("resize", place);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(place);
    if (noteRef.current !== null) {
      observer?.observe(noteRef.current);
    }
    if (hostRef.current !== null) {
      observer?.observe(hostRef.current);
    }
    return () => {
      observer?.disconnect();
      globalThis.removeEventListener("scroll", place, true);
      globalThis.removeEventListener("resize", place);
    };
  }, [hostRef, inDock, isOpen, noteRef]);

  return {
    ...pos,
    hostStyle: inDock === true && isOpen ? { paddingBottom: pos.reserved } : undefined,
  };
};

const useTipDismiss = (
  isOpen: boolean,
  hostRef: RefObject<HTMLSpanElement | null>,
  onClose: () => void,
): void => {
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleOutside = (event: PointerEvent): void => {
      if (event.target instanceof Node && hostRef.current?.contains(event.target) !== true) {
        onClose();
      }
    };
    const handleEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [hostRef, isOpen, onClose]);
};

/** Fixed-position tooltip that also works around disabled controls and dismisses on Escape. */
export const Tip = ({
  children,
  className = "",
  inDock,
  label,
  renderTrigger,
}: TipProps): JSX.Element => {
  type TriggerKind = "click" | "focus" | "hover" | null;
  const noteId = useId();
  const descriptionId = label === null ? undefined : noteId;
  const wrapperDescription = renderTrigger === undefined ? descriptionId : undefined;
  const [trigger, setTrigger] = useState<TriggerKind>(null);
  const hostRef = useRef<HTMLSpanElement>(null);
  const noteRef = useRef<HTMLSpanElement>(null);
  const isOpen = label !== null && trigger !== null;
  const pos = useTipPosition({ inDock, isOpen }, hostRef, noteRef);

  useTipDismiss(isOpen, hostRef, () => {
    setTrigger(null);
  });

  return (
    <>
      <span
        aria-describedby={wrapperDescription}
        className={`[&>button:disabled]:pointer-events-none ${className.length > 0 ? className : "inline-flex"}`}
        onBlur={() => {
          setTrigger(null);
        }}
        onClick={() => {
          if (label !== null) {
            setTrigger((prev) => (prev === "click" ? null : "click"));
          }
        }}
        onFocus={() => {
          if (label !== null) {
            setTrigger("focus");
          }
        }}
        onPointerEnter={(event) => {
          if (label !== null && event.pointerType === "mouse") {
            setTrigger((prev) => (prev === "focus" || prev === "click" ? prev : "hover"));
          }
        }}
        onPointerLeave={() => {
          setTrigger((prev) => (prev === "hover" ? null : prev));
        }}
        ref={hostRef}
        style={pos.hostStyle}
        tabIndex={wrapperDescription === undefined ? undefined : 0}
      >
        {renderTrigger === undefined
          ? children
          : renderTrigger({ "aria-describedby": descriptionId })}
      </span>
      {label !== null &&
        (() => {
          const tooltipNode = (
            <span
              aria-hidden={!isOpen}
              className="bj-pop pointer-events-none fixed z-50 w-max max-w-[min(20rem,calc(100%-1rem))] rounded-md bg-ink px-3 py-2 text-left text-footnote font-normal whitespace-normal text-paper shadow-lg"
              data-open={isOpen ? "" : undefined}
              id={noteId}
              ref={noteRef}
              role="tooltip"
              style={{ left: pos.x, top: pos.y }}
            >
              {label}
            </span>
          );
          return typeof document === "undefined"
            ? tooltipNode
            : createPortal(tooltipNode, document.body);
        })()}
    </>
  );
};
