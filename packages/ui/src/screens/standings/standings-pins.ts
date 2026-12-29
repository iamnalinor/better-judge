import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";

type Pin = { readonly top: number; readonly left: number; readonly width: number };
type RowPin = Pin & { readonly side: "bottom" | "top" };

type StandingsPins = {
  readonly headRef: RefObject<HTMLDivElement | null>;
  readonly headPinRef: RefObject<HTMLDivElement | null>;
  readonly meRef: RefObject<HTMLDivElement | null>;
  readonly tableRef: RefObject<HTMLDivElement | null>;
  readonly pinRef: RefObject<HTMLDivElement | null>;
  readonly isHorizontal: boolean;
  readonly headPin: null | Pin;
  readonly pin: null | RowPin;
  readonly reveal: () => void;
  readonly syncX: () => void;
};

const hasSamePosition = (a: null | Pin, b: Pin): boolean =>
  a !== null && a.top === b.top && a.left === b.left && a.width === b.width;

const siteHeader = (): HTMLElement | null => document.querySelector("[data-site-header]");

type PinTargets = Pick<StandingsPins, "headRef" | "meRef" | "tableRef">;

const watchSizes = (
  table: HTMLElement,
  head: HTMLElement | null,
  resize: () => void,
): ResizeObserver => {
  const header = siteHeader();
  const observer = new ResizeObserver(() => {
    const main = table.closest("main");
    if (header !== null) {
      main?.style.setProperty("--header-h", `${header.offsetHeight}px`);
    }
    if (head !== null) {
      main?.style.setProperty("--thead-h", `${head.offsetHeight}px`);
    }
    resize();
  });
  for (const element of [table, head, header]) {
    if (element !== null) {
      observer.observe(element);
    }
  }
  return observer;
};

const useFixedCopies = (
  minWidth: number,
  position: number,
  { headRef, meRef, tableRef }: PinTargets,
): Pick<StandingsPins, "headPin" | "isHorizontal" | "pin"> => {
  const [isHorizontal, setIsHorizontal] = useState(false);
  const [headPin, setHeadPin] = useState<null | Pin>(null);
  const [pin, setPin] = useState<null | RowPin>(null);
  useLayoutEffect(() => {
    const element = tableRef.current;
    if (element === null || typeof ResizeObserver !== "function") {
      return;
    }
    let frame = 0;
    const measure = (): void => {
      frame = 0;
      const isNarrow = element.clientWidth < minWidth;
      setIsHorizontal(isNarrow);
      if (!isNarrow) {
        return;
      }
      const head = headRef.current?.getBoundingClientRect();
      if (head === undefined) {
        return;
      }
      const table = element.getBoundingClientRect();
      const headerHeight = siteHeader()?.getBoundingClientRect().bottom ?? 0;
      const topEdge = headerHeight + head.height;
      const nextHead = { left: table.left, width: table.width, top: headerHeight };
      setHeadPin((previous) => {
        if (head.top >= headerHeight || table.bottom <= topEdge) {
          return null;
        }
        return hasSamePosition(previous, nextHead) ? previous : nextHead;
      });
      const side = rowSide(
        position < 0 ? undefined : meRef.current?.getBoundingClientRect(),
        topEdge,
      );
      setPin((previous) => {
        if (side === null) {
          return null;
        }
        const nextRow = { ...nextHead, top: topEdge };
        return previous?.side === side && hasSamePosition(previous, nextRow)
          ? previous
          : { ...nextRow, side };
      });
    };
    const schedule = (): void => {
      if (frame === 0) {
        frame = requestAnimationFrame(measure);
      }
    };
    const observer = watchSizes(element, headRef.current, schedule);
    schedule();
    globalThis.addEventListener("scroll", schedule, { passive: true });
    globalThis.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      globalThis.removeEventListener("scroll", schedule);
      globalThis.removeEventListener("resize", schedule);
    };
  }, [headRef, meRef, minWidth, position, tableRef]);
  return isHorizontal ? { isHorizontal, headPin, pin } : { isHorizontal, headPin: null, pin: null };
};

function rowSide(row: DOMRect | undefined, top: number): null | RowPin["side"] {
  if (row === undefined) {
    return null;
  }
  if (row.bottom <= top + 1) {
    return "top";
  }
  return row.top >= globalThis.innerHeight - 1 ? "bottom" : null;
}

/** Prototype scroll behaviour: native sticky on wide displays, fixed synchronized copies on narrow ones. */
export const useStandingsPins = (
  minWidth: number,
  rows: readonly { readonly isCurrentUser: boolean }[],
): StandingsPins => {
  const position = rows.findIndex((row) => row.isCurrentUser);
  const headRef = useRef<HTMLDivElement>(null);
  const headPinRef = useRef<HTMLDivElement>(null);
  const meRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const pinRef = useRef<HTMLDivElement>(null);
  const { headPin, pin, isHorizontal } = useFixedCopies(minWidth, position, {
    headRef,
    meRef,
    tableRef,
  });

  const syncX = useCallback((): void => {
    const left = tableRef.current?.scrollLeft ?? 0;
    for (const element of [headPinRef.current, pinRef.current]) {
      element?.scrollTo(left, 0);
    }
  }, []);
  useLayoutEffect(syncX, [headPin, pin, syncX]);

  const reveal = (): void => {
    const row = meRef.current;
    if (row === null) {
      return;
    }
    const previous = row.previousElementSibling?.getBoundingClientRect();
    const position = (previous?.bottom ?? row.getBoundingClientRect().top) + globalThis.scrollY;
    globalThis.scrollTo({
      top: position - globalThis.innerHeight / 2 + row.offsetHeight / 2,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
    row.classList.remove("bj-flash");
    row.getBoundingClientRect();
    row.classList.add("bj-flash");
  };

  return {
    headRef,
    headPinRef,
    meRef,
    tableRef,
    pinRef,
    isHorizontal,
    headPin,
    pin,
    reveal,
    syncX,
  };
};
