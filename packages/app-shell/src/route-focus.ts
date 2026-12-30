import { type RefObject, useEffect, useRef } from "react";

import { contestHref } from "@better-judge/ui";

const isTextEntryElement = (el: Element | null): boolean =>
  el !== null &&
  (el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLElement && el.isContentEditable));

const waitForHeading = (main: HTMLElement): (() => void) => {
  const events = ["focusin", "keydown", "pointerdown"] as const;
  const stop = (): void => {
    globalThis.cancelAnimationFrame(frame);
    observer.disconnect();
    for (const event of events) {
      document.removeEventListener(event, stop, true);
    }
  };
  const check = (): void => {
    if (
      main.querySelector("[data-bj-no-heading]") !== null ||
      isTextEntryElement(document.activeElement)
    ) {
      stop();
      return;
    }
    const heading = main.querySelector("h1");
    if (heading === null) {
      return;
    }

    stop();
    if (!heading.hasAttribute("tabindex")) {
      heading.tabIndex = -1;
    }
    heading.focus({ preventScroll: true });
  };
  const observer = new MutationObserver(check);
  const frame = globalThis.requestAnimationFrame(() => {
    observer.observe(main, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-bj-no-heading"],
    });
    check();
  });
  for (const event of events) {
    document.addEventListener(event, stop, { capture: true });
  }
  return stop;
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

    return waitForHeading(mainEl);
  }, [mainRef, pathname]);
};
