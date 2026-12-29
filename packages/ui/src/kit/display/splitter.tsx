import {
  type JSX,
  type KeyboardEvent,
  type PointerEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { useMessages } from "../../i18n/messages.ts";

export type SplitterStyle = "dots" | "line" | "pill";

type SplitterRange = {
  readonly value: number;
  readonly min: number;
  readonly max: number;
};

type NoSplitterRange = {
  readonly value?: never;
  readonly min?: never;
  readonly max?: never;
};

export type SplitterProps = {
  readonly orientation: "horizontal" | "vertical";
  readonly styleVariant?: SplitterStyle;
  readonly onDragStart?: () => void;
  /** Total pointer offset in pixels from pointerdown so clamping never desyncs cursor and divider. */
  readonly onDrag: (totalDelta: number) => void;
  readonly onDragEnd?: () => void;
  readonly onReset?: () => void;
  readonly ariaLabel: string;
} & (
  | ((NoSplitterRange | SplitterRange) & { readonly onStep?: never })
  | ({
      /** Incremental keyboard step in pixels when arrow keys are pressed while focused. */
      readonly onStep: (delta: number) => void;
    } & SplitterRange)
);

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
  callbacks: { readonly onStep: (delta: number) => void; readonly onReset?: () => void },
): void => {
  const step = event.shiftKey ? LARGE_STEP : SMALL_STEP;
  const delta = stepDeltaForKey(event.key, isVertical, step);
  if (delta !== null) {
    event.preventDefault();
    callbacks.onStep(delta);
    return;
  }
  if (event.key !== "Home" || callbacks.onReset === undefined) {
    return;
  }
  event.preventDefault();
  callbacks.onReset();
};

const applyBodyDragStyle = (cursor: string): (() => void) => {
  const { style } = document.body;
  const previousCursor = style.cursor;
  const previousUserSelect = style.userSelect;
  style.cursor = cursor;
  style.userSelect = "none";
  return () => {
    style.cursor = previousCursor;
    style.userSelect = previousUserSelect;
  };
};

const useSplitterDrag = ({
  isVertical,
  onDrag,
  onDragEnd,
  onDragStart,
}: Pick<SplitterProps, "onDrag" | "onDragEnd" | "onDragStart"> & {
  readonly isVertical: boolean;
}) => {
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<null | {
    readonly pointerId: number;
    readonly start: number;
    readonly restoreStyle: () => void;
  }>(null);

  useLayoutEffect(
    () => () => {
      dragRef.current?.restoreStyle();
      dragRef.current = null;
    },
    [],
  );

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || dragRef.current !== null) {
      return;
    }
    event.preventDefault();
    dragRef.current = {
      pointerId: event.pointerId,
      start: isVertical ? event.clientX : event.clientY,
      restoreStyle: applyBodyDragStyle(isVertical ? "col-resize" : "row-resize"),
    };
    setDragging(true);
    if (typeof event.currentTarget.setPointerCapture === "function") {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    onDragStart?.();
  };

  const handlePointerEnd = (event: PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (event.pointerId !== drag?.pointerId) {
      return;
    }
    dragRef.current = null;
    setDragging(false);
    drag.restoreStyle();
    if (
      typeof event.currentTarget.hasPointerCapture === "function" &&
      event.currentTarget.hasPointerCapture(event.pointerId)
    ) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    onDragEnd?.();
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (event.pointerId === drag?.pointerId) {
      onDrag((isVertical ? event.clientX : event.clientY) - drag.start);
    }
  };

  return { dragging, handlePointerDown, handlePointerEnd, handlePointerMove };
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
  styleVariant = "dots",
  value,
}: SplitterProps): JSX.Element => {
  const m = useMessages();
  const isVertical = orientation === "vertical";
  const { dragging, handlePointerDown, handlePointerEnd, handlePointerMove } = useSplitterDrag({
    isVertical,
    onDrag,
    ...(onDragEnd !== undefined && { onDragEnd }),
    ...(onDragStart !== undefined && { onDragStart }),
  });

  return (
    <div
      aria-label={ariaLabel}
      aria-orientation={orientation}
      aria-valuemax={max}
      aria-valuemin={min}
      aria-valuenow={value}
      className="bj-splitter splitter"
      data-dragging={dragging ? "true" : undefined}
      data-orientation={orientation}
      data-variant={styleVariant}
      onDoubleClick={onReset}
      onKeyDown={
        onStep === undefined
          ? undefined
          : (event) => {
              handleSplitterKeyDown(event, isVertical, {
                onStep,
                ...(onReset !== undefined && { onReset }),
              });
            }
      }
      onLostPointerCapture={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      role="separator"
      tabIndex={onStep === undefined ? undefined : 0}
      title={m.resize}
    >
      {styleVariant === "dots" && (
        <span aria-hidden="true" className="splitter-dots bj-splitter-dots">
          <i />
          <i />
          <i />
        </span>
      )}
      {styleVariant === "pill" && <span aria-hidden="true" className="splitter-pill" />}
      {styleVariant === "line" && <span aria-hidden="true" className="splitter-line" />}
    </div>
  );
};
