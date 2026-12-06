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
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
        return;
      }
      if (
        (event.key !== "ArrowLeft" && event.key !== "ArrowRight") ||
        isEditableTarget(event.target)
      ) {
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
