import { useEffect } from "react";

const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof Element)) {
    return false;
  }
  // Scrollable regions handle arrows themselves, and an open overlay owns the keyboard.
  if (target.closest('[data-run-scroll], dialog, [role="listbox"]') !== null) {
    return true;
  }
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
};

/** ArrowLeft / ArrowRight without a modifier: the keys the footer shows. */
const isBareArrowKey = (event: KeyboardEvent): boolean =>
  (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
  !event.ctrlKey &&
  !event.metaKey &&
  !event.altKey &&
  !event.shiftKey;

/** Binds ArrowLeft / ArrowRight to the previous and next submission outside editable and overlay targets. */
export const useRunArrowShortcuts = (options: {
  readonly isActive: boolean;
  readonly onPrev?: () => void;
  readonly onNext?: () => void;
}): void => {
  const { isActive, onNext, onPrev } = options;
  useEffect(() => {
    if (!isActive) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      // A control that handled the key (the statement tabs, a menu) has prevented its default:
      // the key is taken, and switching submissions on top of it would undo the control's work.
      if (!isBareArrowKey(event) || event.defaultPrevented || isEditableTarget(event.target)) {
        return;
      }
      const action = event.key === "ArrowLeft" ? onPrev : onNext;
      if (action === undefined) {
        return;
      }
      event.preventDefault();
      action();
    };
    globalThis.addEventListener("keydown", handleKeyDown);
    return () => {
      globalThis.removeEventListener("keydown", handleKeyDown);
    };
  }, [isActive, onNext, onPrev]);
};
