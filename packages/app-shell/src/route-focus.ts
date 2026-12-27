import { type RefObject, useEffect, useRef } from "react";

import { contestHref } from "@better-judge/ui";

const isTextEntryElement = (el: Element | null): boolean =>
  el !== null &&
  (el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLElement && el.isContentEditable));

const didFocusPageHeading = (mainEl: HTMLElement): boolean => {
  const heading = mainEl.querySelector("h1");
  if (!(heading instanceof HTMLElement)) {
    return false;
  }
  if (!heading.hasAttribute("tabindex")) {
    heading.tabIndex = -1;
  }
  heading.focus({ preventScroll: true });
  return true;
};

/** Scrolls to the top and focuses the heading of the new screen after a navigation. */
export const useRouteScrollAndFocus = (
  pathname: string,
  mainRef: RefObject<HTMLElement | null>,
): void => {
  const previousPathRef = useRef(pathname);

  useEffect(() => {
    if (previousPathRef.current === pathname) {
      return;
    }
    previousPathRef.current = pathname;

    globalThis.scrollTo(0, 0);
    const mainEl = mainRef.current;
    if (mainEl === null || pathname === contestHref.login()) {
      return;
    }

    const start = document.activeElement;
    /** Ends the wait once the heading has the focus, or the user has moved it elsewhere. */
    const isSettled = (): boolean => {
      const active = document.activeElement;
      const isMoved = active !== start && active !== document.body;
      return isMoved || isTextEntryElement(active) || didFocusPageHeading(mainEl);
    };
    const observer = new MutationObserver(() => {
      if (isSettled()) {
        observer.disconnect();
      }
    });
    const rafId = globalThis.requestAnimationFrame(() => {
      if (!isSettled()) {
        observer.observe(mainEl, { childList: true, subtree: true });
      }
    });

    return () => {
      globalThis.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [mainRef, pathname]);
};
