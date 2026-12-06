import { type JSX, type KeyboardEvent, type PointerEvent, useRef, useState } from "react";

export type SplitterProps = {
  readonly orientation: "horizontal" | "vertical";
  readonly onDragStart?: () => void;
  /** Total pointer offset in pixels from pointerdown so clamping never desyncs cursor and divider. */
  readonly onDrag: (totalDelta: number) => void;
  /** Incremental keyboard step in pixels when arrow keys are pressed while focused. */
  readonly onStep?: (delta: number) => void;
  readonly onDragEnd?: () => void;
  readonly onReset?: () => void;
  readonly ariaLabel: string;
  readonly value?: number;
  readonly min?: number;
  readonly max?: number;
};

const SMALL_STEP = 16;
const LARGE_STEP = 40;

const stepDeltaForKey = (key: string, isVertical: boolean, step: number): null | number => {
  if (isVertical && key === "ArrowRight") {
    return step;
  }
  if (isVertical && key === "ArrowLeft") {
    return -step;
  }
  if (!isVertical && key === "ArrowDown") {
    return step;
  }
  if (!isVertical && key === "ArrowUp") {
    return -step;
  }
  return null;
};

const handleSplitterKeyDown = (
  event: KeyboardEvent<HTMLDivElement>,
  isVertical: boolean,
  callbacks: { readonly onStep?: (delta: number) => void; readonly onReset?: () => void },
): void => {
  const step = event.shiftKey ? LARGE_STEP : SMALL_STEP;
  const delta = stepDeltaForKey(event.key, isVertical, step);
  if (delta !== null) {
    event.preventDefault();
    callbacks.onStep?.(delta);
    return;
  }
  if (event.key !== "Home") {
    return;
  }
  event.preventDefault();
  callbacks.onReset?.();
};

const setBodyDragStyle = (cursor: string, userSelect: string): void => {
  document.body.style.cursor = cursor;
  document.body.style.userSelect = userSelect;
};

/** Resizable pane divider with a 3-dot grip, pointer capture, and keyboard navigation. */
export const Splitter = ({
  ariaLabel,
  max,
  min,
  onDrag,
  onDragEnd,
  onDragStart,
  onReset,
  onStep,
  orientation,
  value,
}: SplitterProps): JSX.Element => {
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<null | number>(null);
  const isVertical = orientation === "vertical";

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    startRef.current = isVertical ? event.clientX : event.clientY;
    setDragging(true);
    onDragStart?.();
    if (typeof event.currentTarget.setPointerCapture === "function") {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    setBodyDragStyle(isVertical ? "col-resize" : "row-resize", "none");
  };

  const handlePointerEnd = (event: PointerEvent<HTMLDivElement>): void => {
    if (startRef.current === null) {
      return;
    }
    startRef.current = null;
    setDragging(false);
    setBodyDragStyle("", "");
    if (
      typeof event.currentTarget.hasPointerCapture === "function" &&
      event.currentTarget.hasPointerCapture(event.pointerId)
    ) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    onDragEnd?.();
  };

  return (
    <div
      aria-label={ariaLabel}
      aria-orientation={orientation}
      aria-valuemax={max}
      aria-valuemin={min}
      aria-valuenow={value}
      className="bj-splitter"
      data-dragging={dragging ? "true" : undefined}
      data-orientation={orientation}
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        handleSplitterKeyDown(event, isVertical, {
          ...(onStep !== undefined && { onStep }),
          ...(onReset !== undefined && { onReset }),
        });
      }}
      onPointerCancel={handlePointerEnd}
      onPointerDown={handlePointerDown}
      onPointerMove={(event) => {
        if (startRef.current !== null) {
          onDrag((isVertical ? event.clientX : event.clientY) - startRef.current);
        }
      }}
      onPointerUp={handlePointerEnd}
      role="separator"
      tabIndex={0}
      title="Потяни, чтобы изменить размер (двойной клик — сбросить)"
    >
      <span aria-hidden="true" className="bj-splitter-dots">
        <i />
        <i />
        <i />
      </span>
    </div>
  );
};
