import { type CSSProperties, type RefObject, useEffect, useLayoutEffect, useState } from "react";

import { formatInlineError } from "../parts/error-view.ts";

export type PublishedLoader = (signal: AbortSignal) => Promise<string | undefined>;

export type PublishedFetchState =
  | { readonly kind: "error"; readonly message: string }
  | { readonly kind: "idle" }
  | { readonly kind: "loaded"; readonly text: string | undefined }
  | { readonly kind: "loading" };

const computePopoverStyle = (trigger: HTMLElement): CSSProperties => {
  const rect = trigger.getBoundingClientRect();
  const margin = 12;
  if (globalThis.innerWidth < 640) {
    return {
      left: margin,
      right: margin,
      bottom: margin,
      maxHeight: Math.max(200, globalThis.innerHeight - margin * 2),
    };
  }
  const width = Math.min(312, globalThis.innerWidth - margin * 2);
  const left = Math.max(margin, Math.min(rect.left, globalThis.innerWidth - width - margin));
  const spaceAbove = rect.top - margin - 6;
  const spaceBelow = globalThis.innerHeight - rect.bottom - margin - 6;
  const shouldOpenAbove = spaceBelow < 240 && spaceAbove > spaceBelow;
  const maxHeight = Math.max(
    180,
    Math.min(shouldOpenAbove ? spaceAbove : spaceBelow, globalThis.innerHeight - margin * 2),
  );
  return shouldOpenAbove
    ? { left, width, bottom: globalThis.innerHeight - rect.top + 6, maxHeight }
    : { left, width, top: rect.bottom + 6, maxHeight };
};

export const usePopoverPosition = (
  isOpen: boolean,
  triggerRef: RefObject<HTMLButtonElement | null>,
): CSSProperties => {
  const [style, setStyle] = useState<CSSProperties>({});

  useLayoutEffect(() => {
    if (!isOpen) {
      return;
    }
    const update = (): void => {
      if (triggerRef.current !== null) {
        setStyle(computePopoverStyle(triggerRef.current));
      }
    };
    update();
    globalThis.addEventListener("resize", update);
    globalThis.addEventListener("scroll", update, { capture: true });
    return () => {
      globalThis.removeEventListener("resize", update);
      globalThis.removeEventListener("scroll", update, { capture: true });
    };
  }, [isOpen, triggerRef]);

  return style;
};

export const useDismissPopover = (params: {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly popoverRef: RefObject<HTMLDivElement | null>;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
}): void => {
  const { isOpen, onClose, popoverRef, triggerRef } = params;
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") {
        return;
      }
      event.preventDefault();
      onClose();
      triggerRef.current?.focus();
    };
    const handlePointer = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      const isInsidePopover = popoverRef.current?.contains(target) === true;
      const isInsideTrigger = triggerRef.current?.contains(target) === true;
      if (!isInsidePopover && !isInsideTrigger) {
        onClose();
      }
    };
    globalThis.addEventListener("keydown", handleKey);
    globalThis.addEventListener("pointerdown", handlePointer);
    return () => {
      globalThis.removeEventListener("keydown", handleKey);
      globalThis.removeEventListener("pointerdown", handlePointer);
    };
  }, [isOpen, onClose, popoverRef, triggerRef]);
};

const isSignalAborted = (signal: AbortSignal): boolean => signal.aborted;

export const useLazyPublishedOptions = (
  isOpen: boolean,
  loadPublished?: PublishedLoader,
): PublishedFetchState => {
  const [record, setRecord] = useState<{
    readonly loader: PublishedLoader | undefined;
    readonly state: PublishedFetchState;
  }>({ loader: undefined, state: { kind: "idle" } });

  const currentState: PublishedFetchState =
    record.loader === loadPublished ? record.state : { kind: "idle" };

  useEffect(() => {
    if (!isOpen || loadPublished === undefined || currentState.kind !== "idle") {
      return;
    }
    const controller = new AbortController();
    const run = async (): Promise<void> => {
      await Promise.resolve();
      if (isSignalAborted(controller.signal)) {
        return;
      }
      setRecord({ loader: loadPublished, state: { kind: "loading" } });
      try {
        const text = await loadPublished(controller.signal);
        if (!isSignalAborted(controller.signal)) {
          setRecord({ loader: loadPublished, state: { kind: "loaded", text } });
        }
      } catch (error) {
        if (!isSignalAborted(controller.signal)) {
          setRecord({
            loader: loadPublished,
            state: { kind: "error", message: formatInlineError(error) },
          });
        }
      }
    };
    void run();
    return () => {
      controller.abort();
    };
  }, [currentState.kind, isOpen, loadPublished]);

  return loadPublished === undefined ? { kind: "loaded", text: undefined } : currentState;
};
