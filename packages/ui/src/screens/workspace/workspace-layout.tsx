import { type JSX, type ReactNode, useRef, useState } from "react";

import type { ProblemId, ProblemSummary } from "@better-judge/contract";

import type { ProblemResult } from "../parts/problem-results.ts";
import type { SidebarResults } from "./use-sidebar-results.ts";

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
import { MobileProblemStrip, WorkspaceSidebar } from "./workspace-sidebar.tsx";

export type WorkspaceDesktopLayoutProps = {
  readonly problems: readonly ProblemSummary[];
  readonly activeProblemId?: ProblemId;
  readonly sidebar: SidebarResults;
  readonly onPickProblem: (id: ProblemId) => void;
  readonly renderStatement: (width: number) => ReactNode;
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
  sidebar,
  onChange,
  onCommit,
  onPickProblem,
  onReset,
  onToggle,
  problems,
  width,
}: Pick<
  WorkspaceDesktopLayoutProps,
  "activeProblemId" | "onPickProblem" | "problems" | "sidebar"
> & {
  readonly isListOpen: boolean;
  readonly onChange: (value: number) => void;
  readonly onCommit: (next: number) => void;
  readonly onReset: () => void;
  readonly onToggle: () => void;
  readonly width: number;
}): JSX.Element => {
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
          ariaLabel="Изменить ширину списка задач"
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
  height,
  maxHeight,
  onChange,
  onCommit,
  onReset,
}: {
  readonly bottomCard: ReactNode;
  readonly editorCard: ReactNode;
  readonly height: number;
  readonly maxHeight: number;
  readonly onChange: (height: number) => void;
  readonly onCommit: (height: number) => void;
  readonly onReset: () => void;
}): JSX.Element => (
  <section className="flex min-h-0 min-w-0 flex-1 flex-col">
    {editorCard}
    <BoundSplitter
      ariaLabel="Изменить высоту панели тестов"
      invert
      maxSize={maxHeight}
      onChange={onChange}
      onCommit={onCommit}
      onReset={onReset}
      orientation="horizontal"
      pane="bottomH"
      value={height}
    />
    <div className="flex flex-none flex-col" style={{ height }}>
      {bottomCard}
    </div>
  </section>
);

export const WorkspaceDesktopLayout = ({
  activeProblemId,
  bottomCard,
  editorCard,
  sidebar,
  onPickProblem,
  problems,
  renderStatement,
}: WorkspaceDesktopLayoutProps): JSX.Element => {
  const { dimensions, mainRef } = useWorkspaceHeight();
  const [isListOpen, setIsListOpen] = useState(() => matchMedia("(min-width: 1280px)").matches);
  const [split, setSplit] = useState<SplitSizes>(loadSplitSizes);
  const { maxStatement, maxBottom } = workspaceBounds(dimensions, isListOpen ? split.listW : 56);
  const statementWidth = Math.min(split.stmtW, maxStatement);
  const bottomHeight = Math.min(split.bottomH, maxBottom);
  const commit = (next: SplitSizes): void => {
    setSplit(next);
    saveSplitSizes(next);
  };

  return (
    <main
      className="flex h-[calc(100dvh-var(--bj-workspace-top,61px))] min-h-0 flex-none overflow-hidden bg-ground p-2"
      ref={mainRef}
    >
      <ResizableSidebar
        isListOpen={isListOpen}
        onChange={(listW) => {
          setSplit((prev) => ({ ...prev, listW }));
        }}
        onCommit={(listW) => {
          commit({ ...split, listW });
        }}
        onPickProblem={onPickProblem}
        onReset={() => {
          commit({ ...split, listW: DEFAULT_SPLIT.listW });
        }}
        onToggle={() => {
          setIsListOpen((prev) => !prev);
        }}
        problems={problems}
        sidebar={sidebar}
        width={split.listW}
        {...(activeProblemId !== undefined && { activeProblemId })}
      />
      {renderStatement(statementWidth)}
      <BoundSplitter
        ariaLabel="Изменить ширину условия"
        maxSize={maxStatement}
        onChange={(stmtW) => {
          setSplit((prev) => ({ ...prev, stmtW }));
        }}
        onCommit={(stmtW) => {
          commit({ ...split, stmtW });
        }}
        onReset={() => {
          commit({ ...split, stmtW: DEFAULT_SPLIT.stmtW });
        }}
        orientation="vertical"
        pane="stmtW"
        value={statementWidth}
      />
      <ResizableEditor
        bottomCard={bottomCard}
        editorCard={editorCard}
        height={bottomHeight}
        maxHeight={maxBottom}
        onChange={(bottomH) => {
          setSplit((prev) => ({ ...prev, bottomH }));
        }}
        onCommit={(bottomH) => {
          commit({ ...split, bottomH });
        }}
        onReset={() => {
          commit({ ...split, bottomH: DEFAULT_SPLIT.bottomH });
        }}
      />
    </main>
  );
};

export const WorkspaceMobileLayout = ({
  activeProblemId,
  bottomCard,
  editorCard,
  results,
  onPickProblem,
  problems,
  statementPane,
}: {
  readonly problems: readonly ProblemSummary[];
  readonly activeProblemId?: ProblemId;
  readonly results: ReadonlyMap<ProblemId, null | ProblemResult>;
  readonly onPickProblem: (id: ProblemId) => void;
  readonly statementPane: ReactNode;
  readonly editorCard: ReactNode;
  readonly bottomCard: ReactNode;
}): JSX.Element => (
  <main className="flex flex-col gap-2 bg-ground p-2 pb-24">
    <MobileProblemStrip
      onPick={onPickProblem}
      problems={problems}
      results={results}
      {...(activeProblemId !== undefined && { activeProblemId })}
    />
    {statementPane}
    {editorCard}
    <div className="flex min-h-[300px] scroll-mb-24 flex-col">{bottomCard}</div>
  </main>
);
