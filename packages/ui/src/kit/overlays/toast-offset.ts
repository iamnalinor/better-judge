import { type RefObject, useLayoutEffect } from "react";

const GAP = 10;
/** The list starts higher than the first notice to leave room for its shadow: `-mt-5` and `pt-5`. */
const SHADOW = 20;
/** A row of controls starting this close below the free edge would be covered by a notice. */
const REACH = 72;

const bottomOf = (element: Element | null): number => element?.getBoundingClientRect().bottom ?? 0;

/** Bottom edge of the site header and of the marked control rows right below it. */
const freeTop = (): number => {
  let edge = Math.max(0, bottomOf(document.querySelector("[data-site-header]")));
  for (const row of document.querySelectorAll("[data-toasts-below]")) {
    const { bottom, top } = row.getBoundingClientRect();
    if (bottom > edge && top < edge + REACH) {
      edge = bottom;
    }
  }
  return edge;
};

/** Keeps notices below the header and the controls while the page scrolls, resizes or changes. */
export const useToastOffset = (ref: RefObject<HTMLElement | null>, isActive: boolean): void => {
  useLayoutEffect(() => {
    if (!isActive) {
      return;
    }
    let frame = 0;
    const place = (): void => {
      frame = 0;
      const top = freeTop() + GAP;
      ref.current?.style.setProperty("top", `${top}px`);
      ref.current?.style.setProperty("max-height", `calc(100dvh - ${top - SHADOW}px)`);
    };
    const schedule = (): void => {
      if (frame === 0) {
        frame = requestAnimationFrame(place);
      }
    };
    place();
    // Notices outlive the screen that showed them, so the next screen's controls count too.
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    globalThis.addEventListener("scroll", schedule, { capture: true, passive: true });
    globalThis.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      globalThis.removeEventListener("scroll", schedule, { capture: true });
      globalThis.removeEventListener("resize", schedule);
    };
  }, [isActive, ref]);
};
