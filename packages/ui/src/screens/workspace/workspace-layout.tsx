import { type JSX, type ReactNode, useRef, useState } from "react";

import type { ProblemId, ProblemSummary } from "@better-judge/contract";

import type { SidebarResults } from "./use-sidebar-results.ts";

import { useMessages } from "../../i18n/messages.ts";
import { Splitter } from "../../kit/display/splitter.tsx";
import {
  clampSplitSize,
  DEFAULT_SPLIT,
  loadSplitSizes,
  saveSplitSizes,
  SPLIT_LIMITS,
  type SplitSizes,
} from "./drafts.ts";
import { useWorkspaceHeight, workspaceBounds } from "./workspace-bounds.ts";
import { WorkspaceFrame } from "./workspace-frame.tsx";
import { MobileProblemStrip, WorkspaceSidebar } from "./workspace-sidebar.tsx";
import { useIsClientLayout, useIsMediaMatch } from "./workspace-viewport.ts";

type WorkspacePanesProps = {
  readonly isWide: boolean;
  readonly problems: readonly ProblemSummary[];
  readonly activeProblemId?: ProblemId;
  readonly sidebar: SidebarResults;
  readonly onPickProblem: (id: ProblemId) => void;
  readonly renderStatement: (width: number | undefined) => ReactNode;
  readonly editorCard: ReactNode;
  readonly bottomCard: ReactNode;
};

const BoundSplitter = ({
  ariaLabel,
  invert = false,
  maxSize,
  pane,
  onChange,
  onCommit,
  onDragState,
  onReset,
  orientation,
  value,
}: {
  readonly ariaLabel: string;
  readonly orientation: "horizontal" | "vertical";
  readonly pane: keyof SplitSizes;
  readonly value: number;
  readonly invert?: boolean;
  readonly maxSize?: number;
  readonly onChange: (next: number) => void;
  readonly onCommit: (next: number) => void;
  readonly onDragState?: (isDragging: boolean) => void;
  readonly onReset: () => void;
}): JSX.Element => {
  const dragRef = useRef({ start: value, latest: value });
  const { max, min } = SPLIT_LIMITS[pane];
  const maxBound = maxSize ?? max;
  return (
    <Splitter
      ariaLabel={ariaLabel}
      max={maxBound}
      min={min}
      onDrag={(delta) => {
        const signed = invert ? -delta : delta;
        dragRef.current.latest = Math.min(
          maxBound,
          clampSplitSize(pane, dragRef.current.start + signed),
        );
        onChange(dragRef.current.latest);
      }}
      onDragEnd={() => {
        onDragState?.(false);
        onCommit(dragRef.current.latest);
      }}
      onDragStart={() => {
        onDragState?.(true);
        dragRef.current = { start: value, latest: value };
      }}
      onReset={onReset}
      onStep={(delta) => {
        onCommit(Math.min(maxBound, clampSplitSize(pane, value + (invert ? -delta : delta))));
      }}
      orientation={orientation}
      value={value}
    />
  );
};

const ResizableSidebar = ({
  activeProblemId,
  isListOpen,
  maxWidth,
  sidebar,
  onChange,
  onCommit,
  onPickProblem,
  onReset,
  onToggle,
  problems,
  width,
}: Pick<WorkspacePanesProps, "activeProblemId" | "onPickProblem" | "problems" | "sidebar"> & {
  readonly isListOpen: boolean;
  readonly maxWidth: number;
  readonly onChange: (value: number) => void;
  readonly onCommit: (next: number) => void;
  readonly onReset: () => void;
  readonly onToggle: () => void;
  readonly width: number;
}): JSX.Element => {
  const m = useMessages();
  const [isResizing, setIsResizing] = useState(false);
  return (
    <>
      <WorkspaceSidebar
        isOpen={isListOpen}
        isResizing={isResizing}
        onPick={onPickProblem}
        onToggleOpen={onToggle}
        problems={problems}
        sidebar={sidebar}
        width={width}
        {...(activeProblemId !== undefined && { activeProblemId })}
      />
      {isListOpen ? (
        <BoundSplitter
          ariaLabel={m.resizeProblems}
          maxSize={maxWidth}
          onChange={onChange}
          onCommit={onCommit}
          onDragState={setIsResizing}
          onReset={onReset}
          orientation="vertical"
          pane="listW"
          value={width}
        />
      ) : (
        <div className="w-2 flex-none" />
      )}
    </>
  );
};

const ResizableEditor = ({
  bottomCard,
  editorCard,
  isWide,
  height,
  maxHeight,
  onChange,
  onCommit,
  onReset,
}: {
  readonly bottomCard: ReactNode;
  readonly editorCard: ReactNode;
  readonly isWide: boolean;
  readonly height: number;
  readonly maxHeight: number;
  readonly onChange: (height: number) => void;
  readonly onCommit: (height: number) => void;
  readonly onReset: () => void;
}): JSX.Element => {
  const m = useMessages();
  return (
    <section className={isWide ? "flex min-h-0 min-w-0 flex-1 flex-col" : "contents"}>
      {editorCard}
      {isWide && (
        <BoundSplitter
          ariaLabel={m.resizeTests}
          invert
          maxSize={maxHeight}
          onChange={onChange}
          onCommit={onCommit}
          onReset={onReset}
          orientation="horizontal"
          pane="bottomH"
          value={height}
        />
      )}
      <div
        className={isWide ? "flex flex-none flex-col" : "flex min-h-[300px] scroll-mb-24 flex-col"}
        style={isWide ? { height } : undefined}
      >
        {bottomCard}
      </div>
    </section>
  );
};

const useSplitSizes = () => {
  const [split, setSplit] = useState<SplitSizes>(loadSplitSizes);
  const controls = (pane: keyof SplitSizes) => {
    const onCommit = (value: number): void => {
      const next = { ...split, [pane]: value };
      setSplit(next);
      saveSplitSizes(next);
    };
    return {
      onChange: (value: number) => {
        setSplit((previous) => ({ ...previous, [pane]: value }));
      },
      onCommit,
      onReset: () => {
        onCommit(DEFAULT_SPLIT[pane]);
      },
    };
  };

  const isClient = useIsClientLayout();
  return { split: isClient ? split : DEFAULT_SPLIT, controls };
};

/** Keep the same React tree for the statement, editor and running solution across breakpoints. */
export const WorkspacePanes = ({
  activeProblemId,
  bottomCard,
  editorCard,
  isWide,
  sidebar,
  onPickProblem,
  problems,
  renderStatement,
}: WorkspacePanesProps): JSX.Element => {
  const m = useMessages();
  const { dimensions, mainRef } = useWorkspaceHeight(isWide);
  const [listChoice, setListChoice] = useState<boolean>();
  const isDefaultOpen = useIsMediaMatch("(min-width: 1280px)", false);
  const isListOpen = listChoice ?? isDefaultOpen;
  const { split, controls } = useSplitSizes();
  const { maxStatement, maxBottom, maxList, listWidth } = workspaceBounds(
    dimensions,
    split.listW,
    isListOpen,
  );
  const statementWidth = Math.min(split.stmtW, maxStatement);
  const bottomHeight = Math.min(split.bottomH, maxBottom);
  return (
    <WorkspaceFrame isListOpen={isListOpen} isWide={isWide} mainRef={mainRef}>
      {isWide ? (
        <ResizableSidebar
          isListOpen={isListOpen}
          {...controls("listW")}
          maxWidth={maxList}
          onPickProblem={onPickProblem}
          onToggle={() => {
            setListChoice(!isListOpen);
          }}
          problems={problems}
          sidebar={sidebar}
          width={listWidth}
          {...(activeProblemId !== undefined && { activeProblemId })}
        />
      ) : (
        <MobileProblemStrip
          onPick={onPickProblem}
          problems={problems}
          results={sidebar.results}
          {...(activeProblemId !== undefined && { activeProblemId })}
        />
      )}
      {renderStatement(isWide ? statementWidth : undefined)}
      {isWide && (
        <BoundSplitter
          ariaLabel={m.resizeStatement}
          maxSize={maxStatement}
          {...controls("stmtW")}
          orientation="vertical"
          pane="stmtW"
          value={statementWidth}
        />
      )}
      <ResizableEditor
        bottomCard={bottomCard}
        editorCard={editorCard}
        height={bottomHeight}
        isWide={isWide}
        maxHeight={maxBottom}
        {...controls("bottomH")}
      />
    </WorkspaceFrame>
  );
};
