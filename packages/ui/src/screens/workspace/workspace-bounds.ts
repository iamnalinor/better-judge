import { type RefObject, useLayoutEffect, useRef, useState } from "react";

import { SPLIT_LIMITS } from "./drafts.ts";

type Dimensions = { readonly width: number; readonly height: number };
export const useWorkspaceHeight = (
  isWide: boolean,
): {
  readonly dimensions: Dimensions;
  readonly mainRef: RefObject<HTMLElement | null>;
} => {
  const mainRef = useRef<HTMLElement>(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const main = mainRef.current;
    if (!isWide || main === null) {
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
  }, [isWide]);
  return { dimensions, mainRef };
};

const EDITOR_MIN = 356;
// WorkspaceFrame horizontal padding (p-2 = 16 px) plus vertical splitters (10 px each) or collapsed gap (8 px).
const OPEN_GUTTERS = 36;
const COLLAPSED_GUTTERS = 34;

export const workspaceBounds = (
  dimensions: Dimensions,
  preferredWidth: number,
  isListOpen: boolean,
): {
  readonly listWidth: number;
  readonly maxList: number;
  readonly maxStatement: number;
  readonly maxBottom: number;
} => {
  const maxList =
    dimensions.width === 0
      ? SPLIT_LIMITS.listW.max
      : Math.max(
          SPLIT_LIMITS.listW.min,
          Math.min(
            SPLIT_LIMITS.listW.max,
            dimensions.width - OPEN_GUTTERS - SPLIT_LIMITS.stmtW.min - EDITOR_MIN,
          ),
        );
  const listWidth = Math.min(maxList, preferredWidth);
  const gutters = isListOpen ? OPEN_GUTTERS : COLLAPSED_GUTTERS;
  const availableWidth = dimensions.width - (isListOpen ? listWidth : 56) - gutters;
  const minEditorWidth = Math.max(EDITOR_MIN, Math.round(availableWidth / 3));
  const maxStatement =
    dimensions.width === 0
      ? SPLIT_LIMITS.stmtW.max
      : Math.min(
          SPLIT_LIMITS.stmtW.max,
          Math.max(SPLIT_LIMITS.stmtW.min, availableWidth - minEditorWidth),
        );
  const maxBottom =
    dimensions.height === 0
      ? SPLIT_LIMITS.bottomH.max
      : Math.max(160, Math.min(580, dimensions.height - 176));
  return { listWidth, maxList, maxStatement, maxBottom };
};
