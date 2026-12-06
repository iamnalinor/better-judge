import type { JSX } from "react";

import type { ProblemId, ProblemSummary, RunSummary } from "@better-judge/contract";

import { PanelClose, PanelOpen } from "../../kit/primitives/icons.tsx";
import { ProblemRow, RailItem } from "./problem-list.tsx";

export type WorkspaceSidebarProps = {
  readonly problems: readonly ProblemSummary[];
  readonly activeProblemId?: ProblemId;
  readonly latestByProblem: ReadonlyMap<ProblemId, RunSummary>;
  readonly isOpen: boolean;
  readonly width: number;
  readonly onToggleOpen: () => void;
  readonly onPick: (id: ProblemId) => void;
};

export const WorkspaceSidebar = ({
  activeProblemId,
  isOpen,
  latestByProblem,
  onPick,
  onToggleOpen,
  problems,
  width,
}: WorkspaceSidebarProps): JSX.Element => (
  <aside
    aria-label="Задачи"
    className="flex flex-none flex-col overflow-hidden rounded-lg border border-rule bg-card"
    style={{ width: isOpen ? width : 56 }}
  >
    <div className="flex h-11 flex-none items-center justify-between border-b border-rule px-3">
      {isOpen && <span className="pl-2 text-footnote font-semibold text-muted">Задачи</span>}
      <button
        aria-label={isOpen ? "Свернуть список задач" : "Развернуть список задач"}
        className="not-disabled:hover:bg-wash bj-press flex size-8 items-center justify-center rounded-md border-0 bg-transparent text-muted"
        onClick={onToggleOpen}
        type="button"
      >
        {isOpen ? <PanelClose size={18} /> : <PanelOpen size={18} />}
      </button>
    </div>
    <div className="min-h-0 flex-1 overflow-auto">
      {problems.map((item) => {
        const latest = latestByProblem.get(item.id);
        return isOpen ? (
          <ProblemRow
            isCurrent={item.id === activeProblemId}
            key={item.id}
            onPick={onPick}
            problem={item}
            {...(latest !== undefined && { latestRun: latest })}
          />
        ) : (
          <RailItem
            isCurrent={item.id === activeProblemId}
            key={item.id}
            onPick={onPick}
            problem={item}
            {...(latest !== undefined && { latestRun: latest })}
          />
        );
      })}
    </div>
  </aside>
);

export const MobileProblemStrip = ({
  activeProblemId,
  latestByProblem,
  onPick,
  problems,
}: {
  readonly problems: readonly ProblemSummary[];
  readonly activeProblemId?: ProblemId;
  readonly latestByProblem: ReadonlyMap<ProblemId, RunSummary>;
  readonly onPick: (id: ProblemId) => void;
}): JSX.Element => (
  <nav
    aria-label="Задачи"
    className="flex items-center gap-1 overflow-x-auto rounded-lg border border-rule bg-card px-3 py-1.5"
  >
    {problems.map((item) => {
      const latest = latestByProblem.get(item.id);
      return (
        <RailItem
          horizontal
          isCurrent={item.id === activeProblemId}
          key={item.id}
          onPick={onPick}
          problem={item}
          {...(latest !== undefined && { latestRun: latest })}
        />
      );
    })}
  </nav>
);
