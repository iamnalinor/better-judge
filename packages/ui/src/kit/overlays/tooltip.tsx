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

export type TipProps = {
  readonly label: null | string;
  readonly className?: string;
  readonly children: ReactNode;
};

const useTipPosition = (
  isOpen: boolean,
  hostRef: RefObject<HTMLSpanElement | null>,
  noteRef: RefObject<HTMLSpanElement | null>,
): { readonly x: number; readonly y: number } => {
  const [pos, setPos] = useState({ x: -9999, y: -9999 });

  useLayoutEffect(() => {
    if (!isOpen) {
      return;
    }
    const place = (): void => {
      const rect = hostRef.current?.getBoundingClientRect();
      const note = noteRef.current;
      if (rect === undefined || note === null) {
        return;
      }
      const maxLeft = document.documentElement.clientWidth - note.offsetWidth - 8;
      const x = Math.max(8, Math.min(rect.left + (rect.width - note.offsetWidth) / 2, maxLeft));
      setPos({ x, y: rect.bottom + 8 });
    };
    place();
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(place);
    if (noteRef.current !== null) {
      observer.observe(noteRef.current);
    }
    if (hostRef.current !== null) {
      observer.observe(hostRef.current);
    }
    return () => {
      observer.disconnect();
    };
  }, [hostRef, isOpen, noteRef]);

  return pos;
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
export const Tip = ({ children, className = "", label }: TipProps): JSX.Element => {
  type TriggerKind = "click" | "focus" | "hover" | null;
  const noteId = useId();
  const [trigger, setTrigger] = useState<TriggerKind>(null);
  const hostRef = useRef<HTMLSpanElement>(null);
  const noteRef = useRef<HTMLSpanElement>(null);
  const isOpen = label !== null && trigger !== null;
  const pos = useTipPosition(isOpen, hostRef, noteRef);

  useTipDismiss(isOpen, hostRef, () => {
    setTrigger(null);
  });

  return (
    <>
      <span
        aria-describedby={label === null ? undefined : noteId}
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
            setTrigger((prev) => (prev === "focus" ? prev : "hover"));
          }
        }}
        onPointerLeave={() => {
          setTrigger((prev) => (prev === "hover" ? null : prev));
        }}
        ref={hostRef}
        tabIndex={label === null ? undefined : 0}
      >
        {children}
      </span>
      {label !== null && (
        <span
          className="bj-pop pointer-events-none fixed z-50 w-max max-w-[min(20rem,calc(100%-1rem))] rounded-md bg-ink px-3 py-2 text-left text-footnote font-normal whitespace-normal text-paper shadow-lg"
          hidden={!isOpen}
          id={noteId}
          ref={noteRef}
          role="tooltip"
          style={{ left: pos.x, top: pos.y }}
        >
          {label}
        </span>
      )}
    </>
  );
};
