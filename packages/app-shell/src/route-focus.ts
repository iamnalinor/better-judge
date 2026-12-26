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

    let isCancelled = false;
    let observer: MutationObserver | null = null;
    const rafId = globalThis.requestAnimationFrame(() => {
      if (
        isCancelled ||
        isTextEntryElement(document.activeElement) ||
        didFocusPageHeading(mainEl)
      ) {
        return;
      }
      observer = new MutationObserver(() => {
        if (
          isCancelled ||
          isTextEntryElement(document.activeElement) ||
          !didFocusPageHeading(mainEl)
        ) {
          return;
        }
        observer?.disconnect();
        observer = null;
      });
      observer.observe(mainEl, { childList: true, subtree: true });
    });

    return () => {
      isCancelled = true;
      globalThis.cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, [mainRef, pathname]);
};
