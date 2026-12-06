import { type JSX, type ReactNode, useRef, useState } from "react";

import type { ProblemId, ProblemSummary, RunSummary } from "@better-judge/contract";

import { Splitter } from "../../kit/display/splitter.tsx";
import {
  clampSplitSize,
  DEFAULT_SPLIT,
  loadSplitSizes,
  saveSplitSizes,
  SPLIT_LIMITS,
  type SplitSizes,
} from "./drafts.ts";
import { MobileProblemStrip, WorkspaceSidebar } from "./workspace-sidebar.tsx";

export type WorkspaceDesktopLayoutProps = {
  readonly problems: readonly ProblemSummary[];
  readonly activeProblemId?: ProblemId;
  readonly latestByProblem: ReadonlyMap<ProblemId, RunSummary>;
  readonly onPickProblem: (id: ProblemId) => void;
  readonly renderStatement: (width: number) => ReactNode;
  readonly editorCard: ReactNode;
  readonly bottomCard: ReactNode;
};

const BoundSplitter = ({
  ariaLabel,
  invert = false,
  pane,
  onChange,
  onCommit,
  onReset,
  orientation,
  value,
}: {
  readonly ariaLabel: string;
  readonly orientation: "horizontal" | "vertical";
  readonly pane: keyof SplitSizes;
  readonly value: number;
  readonly invert?: boolean;
  readonly onChange: (next: number) => void;
  readonly onCommit: (next: number) => void;
  readonly onReset: () => void;
}): JSX.Element => {
  const dragRef = useRef({ start: value, latest: value });
  const { max, min } = SPLIT_LIMITS[pane];
  return (
    <Splitter
      ariaLabel={ariaLabel}
      max={max}
      min={min}
      onDrag={(delta) => {
        const signed = invert ? -delta : delta;
        dragRef.current.latest = clampSplitSize(pane, dragRef.current.start + signed);
        onChange(dragRef.current.latest);
      }}
      onDragEnd={() => {
        onCommit(dragRef.current.latest);
      }}
      onDragStart={() => {
        dragRef.current = { start: value, latest: value };
      }}
      onReset={onReset}
      onStep={(delta) => {
        onCommit(clampSplitSize(pane, value + (invert ? -delta : delta)));
      }}
      orientation={orientation}
      value={value}
    />
  );
};

const ResizableSidebar = ({
  activeProblemId,
  isListOpen,
  latestByProblem,
  onChange,
  onCommit,
  onPickProblem,
  onReset,
  onToggle,
  problems,
  width,
}: Pick<
  WorkspaceDesktopLayoutProps,
  "activeProblemId" | "latestByProblem" | "onPickProblem" | "problems"
> & {
  readonly isListOpen: boolean;
  readonly onChange: (value: number) => void;
  readonly onCommit: (next: number) => void;
  readonly onReset: () => void;
  readonly onToggle: () => void;
  readonly width: number;
}): JSX.Element => (
  <>
    <WorkspaceSidebar
      isOpen={isListOpen}
      latestByProblem={latestByProblem}
      onPick={onPickProblem}
      onToggleOpen={onToggle}
      problems={problems}
      width={width}
      {...(activeProblemId !== undefined && { activeProblemId })}
    />
    {isListOpen ? (
      <BoundSplitter
        ariaLabel="Изменить ширину списка задач"
        onChange={onChange}
        onCommit={onCommit}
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

const BottomPanel = ({
  children,
  height,
}: {
  readonly children: ReactNode;
  readonly height: number;
}): JSX.Element => (
  <div className="flex flex-none flex-col" style={{ height, minHeight: SPLIT_LIMITS.bottomH.min }}>
    {children}
  </div>
);

export const WorkspaceDesktopLayout = ({
  activeProblemId,
  bottomCard,
  editorCard,
  latestByProblem,
  onPickProblem,
  problems,
  renderStatement,
}: WorkspaceDesktopLayoutProps): JSX.Element => {
  const [isListOpen, setIsListOpen] = useState(true);
  const [split, setSplit] = useState<SplitSizes>(loadSplitSizes);
  const commit = (next: SplitSizes): void => {
    setSplit(next);
    saveSplitSizes(next);
  };

  return (
    <main className="flex min-h-[calc(100dvh-64px)] flex-1 overflow-hidden bg-ground p-2">
      <ResizableSidebar
        isListOpen={isListOpen}
        latestByProblem={latestByProblem}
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
        width={split.listW}
        {...(activeProblemId !== undefined && { activeProblemId })}
      />
      {renderStatement(split.stmtW)}
      <BoundSplitter
        ariaLabel="Изменить ширину условия"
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
        value={split.stmtW}
      />
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        {editorCard}
        <BoundSplitter
          ariaLabel="Изменить высоту нижней панели"
          invert
          onChange={(bottomH) => {
            setSplit((prev) => ({ ...prev, bottomH }));
          }}
          onCommit={(bottomH) => {
            commit({ ...split, bottomH });
          }}
          onReset={() => {
            commit({ ...split, bottomH: DEFAULT_SPLIT.bottomH });
          }}
          orientation="horizontal"
          pane="bottomH"
          value={split.bottomH}
        />
        <BottomPanel height={split.bottomH}>{bottomCard}</BottomPanel>
      </section>
    </main>
  );
};

export const WorkspaceMobileLayout = ({
  activeProblemId,
  bottomCard,
  editorCard,
  latestByProblem,
  onPickProblem,
  problems,
  statementPane,
}: {
  readonly problems: readonly ProblemSummary[];
  readonly activeProblemId?: ProblemId;
  readonly latestByProblem: ReadonlyMap<ProblemId, RunSummary>;
  readonly onPickProblem: (id: ProblemId) => void;
  readonly statementPane: ReactNode;
  readonly editorCard: ReactNode;
  readonly bottomCard: ReactNode;
}): JSX.Element => (
  <main className="flex flex-col gap-2 bg-ground p-2 pb-16">
    <MobileProblemStrip
      latestByProblem={latestByProblem}
      onPick={onPickProblem}
      problems={problems}
      {...(activeProblemId !== undefined && { activeProblemId })}
    />
    {statementPane}
    {editorCard}
    <div className="flex min-h-[200px] flex-col">{bottomCard}</div>
  </main>
);
