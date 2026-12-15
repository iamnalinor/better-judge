import { type JSX, type ReactNode, useLayoutEffect, useRef } from "react";

type Fade = {
  readonly end: number;
  readonly hasFullFirstLine: boolean;
};

const multilineFade = (element: HTMLSpanElement, isClippedHorizontally: boolean): Fade | null => {
  // Word wrapping can leave a gap before the edge on the last visible line.
  const range = document.createRange();
  range.selectNodeContents(element);
  const rects = [...range.getClientRects()];
  const first = rects[0];
  const box = element.getBoundingClientRect();
  if (first === undefined || box.width === 0) {
    return null;
  }

  const cutoff = first.top + box.height - 1; // Allow for subpixel rounding of line boxes.
  const last = rects.findLast((rect) => rect.top < cutoff);
  if (last === undefined || (!isClippedHorizontally && rects.every((rect) => rect.top < cutoff))) {
    return null;
  }
  const right = Math.max(
    ...rects.filter((rect) => rect.top === last.top).map((rect) => rect.right),
  );
  return {
    end: Math.min(100, ((right - box.left) / box.width) * 100),
    hasFullFirstLine: last.top > first.top,
  };
};

const measureFade = (element: HTMLSpanElement, lines: 1 | 2): Fade | null => {
  const isClippedHorizontally = element.scrollWidth > element.clientWidth;
  if (lines === 1) {
    return isClippedHorizontally ? { end: 100, hasFullFirstLine: false } : null;
  }
  return isClippedHorizontally || element.scrollHeight > element.clientHeight
    ? multilineFade(element, isClippedHorizontally)
    : null;
};

export const FadingText = ({
  children,
  className,
  lines = 1,
  title,
}: {
  readonly children: ReactNode;
  readonly className: string;
  readonly lines?: 1 | 2;
  readonly title?: string | undefined;
}): JSX.Element => {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) {
      return;
    }
    const update = (): void => {
      const { dataset, style } = element;
      const fade = measureFade(element, lines);
      if (fade === null) {
        delete dataset["faded"];
        return;
      }
      style.setProperty("--bj-fade-end", `${fade.end}%`);
      style.setProperty("--bj-unfaded-height", fade.hasFullFirstLine ? "1lh" : "0px");
      dataset["faded"] = "";
    };
    update();

    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null;
    observer?.observe(element);
    const fonts = "fonts" in document ? document.fonts : null;
    fonts?.addEventListener("loadingdone", update);
    return () => {
      observer?.disconnect();
      fonts?.removeEventListener("loadingdone", update);
    };
  }, [children, lines]);

  return (
    <span className={`bj-fading-text ${className}`} data-lines={lines} ref={ref} title={title}>
      {children}
    </span>
  );
};
