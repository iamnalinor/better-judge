import {
  type JSX,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { useMessages } from "../../i18n/messages.ts";
import { X } from "../primitives/icons.tsx";

export type ModalSize = "lg" | "md" | "sm";

export type ModalProps = {
  readonly open: boolean;
  readonly title: string;
  readonly size?: ModalSize;
  readonly dismissible?: boolean;
  readonly onClose: () => void;
  /** For flows where the opener disappears while the dialog is open. */
  readonly returnFocus?: (() => void) | undefined;
  readonly children: ReactNode;
};

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

const getFocusableElements = (container: HTMLElement): HTMLElement[] =>
  [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
    (el) => !el.hasAttribute("inert") && el.getAttribute("aria-hidden") !== "true",
  );

const trapTabKey = (event: KeyboardEvent<HTMLElement>, container: HTMLElement): void => {
  const focusables = getFocusableElements(container);
  if (focusables.length === 0) {
    event.preventDefault();
    container.focus();
    return;
  }
  const first = focusables[0];
  const last = focusables.at(-1);
  if (first === undefined || last === undefined) {
    return;
  }
  const active = document.activeElement;
  if (event.shiftKey && (active === first || !container.contains(active))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || !container.contains(active))) {
    event.preventDefault();
    first.focus();
  }
};

const useModalLifecycle = (
  {
    isOpen,
    returnFocus,
  }: { readonly isOpen: boolean; readonly returnFocus: ModalProps["returnFocus"] },
  dialogRef: RefObject<HTMLDialogElement | null>,
  cardRef: RefObject<HTMLDivElement | null>,
): void => {
  const restoreFocus = useEffectEvent((previous: HTMLElement | null) => {
    if (returnFocus === undefined) {
      previous?.focus();
    } else {
      returnFocus();
    }
  });

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || dialog === null) {
      return;
    }
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open && typeof dialog.showModal === "function") {
      dialog.showModal();
    }
    return () => {
      if (dialog.open && typeof dialog.close === "function") {
        dialog.close();
      }
      restoreFocus(previous);
    };
  }, [dialogRef, isOpen]);

  useEffect(() => {
    if (!isOpen || cardRef.current === null) {
      return;
    }
    const focusables = getFocusableElements(cardRef.current);
    const initial =
      focusables.find((el) => el.dataset["modalFocus"] !== undefined) ??
      focusables.find((el) => el.dataset["modalClose"] === undefined) ??
      focusables[0];
    (initial ?? cardRef.current).focus();
  }, [cardRef, isOpen]);
};

const EXIT_MS = 150;

type MotionState = "closing" | "entering" | "open";

/** Keeps the dialog mounted through its 150 ms exit; entering promotes to "open" two frames after mount so the transition never skips. */
const useModalMotion = (
  isOpen: boolean,
): { readonly isRendered: boolean; readonly state: MotionState } => {
  const [isLeaving, setIsLeaving] = useState(false);
  const [isSettled, setIsSettled] = useState(false);
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    setIsLeaving(!isOpen);
  }
  useLayoutEffect(() => {
    if (!isOpen) {
      const timer = globalThis.setTimeout(() => {
        setIsLeaving(false);
      }, EXIT_MS);
      return () => {
        clearTimeout(timer);
      };
    }
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        setIsSettled(true);
      });
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
      setIsSettled(false);
    };
  }, [isOpen]);
  let state: MotionState = "entering";
  if (!isOpen) {
    state = "closing";
  } else if (isSettled) {
    state = "open";
  }
  return { isRendered: isOpen || isLeaving, state };
};

/** Accessible modal dialog with Escape dismissal, backdrop click, focus trap, and focus restoration. */
export const Modal = ({
  children,
  dismissible = true,
  onClose,
  open,
  returnFocus,
  size = "md",
  title,
}: ModalProps): JSX.Element | null => {
  const m = useMessages();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const { isRendered, state } = useModalMotion(open);
  useModalLifecycle({ isOpen: isRendered, returnFocus }, dialogRef, cardRef);

  if (!isRendered || typeof document === "undefined") {
    return null;
  }

  const requestClose = (): void => {
    if (dismissible) {
      onClose();
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDialogElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      requestClose();
      return;
    }
    if (event.key === "Tab" && cardRef.current !== null) {
      trapTabKey(event, cardRef.current);
    }
  };

  return createPortal(
    <dialog
      aria-labelledby={titleId}
      aria-modal="true"
      className="bj-modal-dialog"
      data-state={state}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onKeyDown={handleKeyDown}
      ref={dialogRef}
    >
      <div aria-hidden="true" className="bj-modal-backdrop" onClick={requestClose} />
      <div className="bj-modal-slot" data-size={size}>
        <div className="bj-modal-card" ref={cardRef} tabIndex={-1}>
          <button
            aria-label={m.close}
            className="bj-press hit-44 absolute top-3 right-3 z-10 flex size-8 items-center justify-center rounded-md border-0 bg-transparent text-muted not-disabled:hover:bg-wash not-disabled:hover:text-ink"
            data-modal-close=""
            disabled={!dismissible}
            onClick={requestClose}
            type="button"
          >
            <X size={18} />
          </button>
          <h2 className="m-0 mr-8 mb-4 text-body font-semibold text-ink" id={titleId}>
            {title}
          </h2>
          {children}
        </div>
      </div>
    </dialog>,
    document.body,
  );
};
