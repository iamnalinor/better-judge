import { type RefObject, useLayoutEffect } from "react";

import type { ProblemId, ProblemSummary } from "@better-judge/contract";

/** Paint the portion of the rows clipped by a classic scrollbar, behind its native track. */
const paintGutter = (list: HTMLElement): void => {
  const width = list.offsetWidth - list.clientWidth;
  list.style.setProperty("--bj-gutter-width", `${width}px`);
  if (width === 0) {
    return;
  }
  const stripes = Array.from(list.querySelectorAll<HTMLButtonElement>(":scope > button"), (row) => {
    const start = row.offsetTop;
    const divider = start + row.offsetHeight - 1;
    const fill = row.getAttribute("aria-current") === "true" ? "var(--wash)" : "transparent";
    return `${fill} ${start}px ${divider}px, var(--rule) ${divider}px ${divider + 1}px`;
  });
  list.style.setProperty("--bj-gutter-rows", `linear-gradient(${stripes.join(", ")})`);
  list.style.setProperty("--bj-gutter-height", `${list.scrollHeight}px`);
};

export const useProblemListGutter = (
  listRef: RefObject<HTMLElement | null>,
  {
    problems,
    active,
    isOpen,
  }: {
    readonly problems: readonly ProblemSummary[];
    readonly active: ProblemId | undefined;
    readonly isOpen: boolean;
  },
): void => {
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list === null || typeof ResizeObserver === "undefined") {
      return;
    }
    const updatePaint = (): void => {
      paintGutter(list);
    };
    const updateScroll = (): void => {
      list.style.setProperty("--bj-gutter-scroll", `${-list.scrollTop}px`);
    };
    const observer = new ResizeObserver(updatePaint);
    observer.observe(list);
    for (const row of list.children) {
      observer.observe(row);
    }
    updatePaint();
    if (!CSS.supports("animation-timeline: scroll(self block)")) {
      updateScroll();
      list.addEventListener("scroll", updateScroll, { passive: true });
    }
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", updateScroll);
    };
  }, [active, isOpen, listRef, problems]);
};
