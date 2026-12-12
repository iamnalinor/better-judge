import { type RefObject, useLayoutEffect, useRef, useState } from "react";

import { SPLIT_LIMITS } from "./drafts.ts";

type Dimensions = { readonly width: number; readonly height: number };
export const useWorkspaceHeight = (): {
  readonly dimensions: Dimensions;
  readonly mainRef: RefObject<HTMLElement | null>;
} => {
  const mainRef = useRef<HTMLElement>(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const main = mainRef.current;
    if (main === null) {
      return;
    }
    const header = document.querySelector("[data-site-header]");
    const resize = () => {
      if (header !== null) {
        main.style.setProperty("--bj-workspace-top", `${header.getBoundingClientRect().bottom}px`);
      }
      const { clientHeight: height, clientWidth: width } = main;
      setDimensions((previous) =>
        previous.height === height && previous.width === width ? previous : { height, width },
      );
    };
    resize();
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(resize);
    observer.observe(main);
    if (header !== null) {
      observer.observe(header);
    }
    return () => {
      observer.disconnect();
    };
  }, []);
  return { dimensions, mainRef };
};

export const workspaceBounds = (
  dimensions: Dimensions,
  listWidth: number,
): { readonly maxStatement: number; readonly maxBottom: number } => {
  const availableWidth = dimensions.width - listWidth - 32;
  const minEditorWidth = Math.max(356, Math.round(availableWidth / 3));
  const maxStatement =
    dimensions.width === 0
      ? SPLIT_LIMITS.stmtW.max
      : Math.min(SPLIT_LIMITS.stmtW.max, Math.max(280, availableWidth - minEditorWidth));
  const maxBottom =
    dimensions.height === 0
      ? SPLIT_LIMITS.bottomH.max
      : Math.max(160, Math.min(580, dimensions.height - 176));
  return { maxStatement, maxBottom };
};
