import { type JSX, type ReactNode, useRef, useState } from "react";

import type { ProblemId, ProblemSummary, RunSummary } from "@better-judge/contract";

import { Splitter } from "../../kit/display/splitter.tsx";
import { DEFAULT_SPLIT, loadSplitSizes, saveSplitSizes, type SplitSizes } from "./drafts.ts";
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

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

const BoundSplitter = ({
  ariaLabel,
  invert = false,
  max,
  min,
  onChange,
  onCommit,
  onReset,
  orientation,
  value,
}: {
  readonly ariaLabel: string;
  readonly orientation: "horizontal" | "vertical";
  readonly min: number;
  readonly max: number;
  readonly value: number;
  readonly invert?: boolean;
  readonly onChange: (next: number) => void;
  readonly onCommit: () => void;
  readonly onReset: () => void;
}): JSX.Element => {
  const startRef = useRef(0);
  return (
    <Splitter
      ariaLabel={ariaLabel}
      max={max}
      min={min}
      onDrag={(delta) => {
        const signed = invert ? -delta : delta;
        onChange(clamp(startRef.current + signed, min, max));
      }}
      onDragEnd={onCommit}
      onDragStart={() => {
        startRef.current = value;
      }}
      onReset={onReset}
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
  readonly onCommit: () => void;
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
        max={480}
        min={220}
        onChange={onChange}
        onCommit={onCommit}
        onReset={onReset}
        orientation="vertical"
        value={width}
      />
    ) : (
      <div className="w-2 flex-none" />
    )}
  </>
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
        onCommit={() => {
          saveSplitSizes(split);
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
        max={960}
        min={280}
        onChange={(stmtW) => {
          setSplit((prev) => ({ ...prev, stmtW }));
        }}
        onCommit={() => {
          saveSplitSizes(split);
        }}
        onReset={() => {
          commit({ ...split, stmtW: DEFAULT_SPLIT.stmtW });
        }}
        orientation="vertical"
        value={split.stmtW}
      />
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        {editorCard}
        <BoundSplitter
          ariaLabel="Изменить высоту нижней панели"
          invert
          max={560}
          min={140}
          onChange={(bottomH) => {
            setSplit((prev) => ({ ...prev, bottomH }));
          }}
          onCommit={() => {
            saveSplitSizes(split);
          }}
          onReset={() => {
            commit({ ...split, bottomH: DEFAULT_SPLIT.bottomH });
          }}
          orientation="horizontal"
          value={split.bottomH}
        />
        <div className="flex min-h-[200px] flex-none flex-col" style={{ height: split.bottomH }}>
          {bottomCard}
        </div>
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
