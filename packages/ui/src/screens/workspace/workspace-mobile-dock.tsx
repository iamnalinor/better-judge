import type { JSX, ReactNode } from "react";

import type { WorkspaceModel } from "./use-workspace-state.ts";

import { VerdictChip } from "../../kit/display/verdict.tsx";
import { Spinner } from "../../kit/primitives/icons.tsx";
import { isWaitingVerdict, verdictShortLabel, verdictTooltip } from "../parts/verdict-format.ts";

export const MobileEditorDock = ({
  children,
  status,
}: {
  readonly children: ReactNode;
  readonly status: ReactNode;
}): JSX.Element => (
  <div
    className="fixed inset-x-0 bottom-0 z-30 flex items-start gap-2 border-t border-rule bg-paper/95 px-4 pt-2.5 pb-[max(10px,env(safe-area-inset-bottom))] sm:px-6"
    data-dock=""
  >
    <div className="min-w-0 flex-1">{status}</div>
    {children}
  </div>
);

export const WorkspaceDockStatus = ({
  model,
  onClick,
  sending,
}: {
  readonly model: WorkspaceModel;
  readonly onClick: () => void;
  readonly sending: boolean;
}): JSX.Element | null => {
  const latest = model.problemRunsQuery.data?.toSorted((a, b) => b.submittedAt - a.submittedAt)[0];
  const isPending = sending || (latest !== undefined && isWaitingVerdict(latest.verdict));
  if (!isPending && latest === undefined) {
    return null;
  }
  return (
    <button
      className="flex min-h-11 min-w-11 items-center gap-2 text-left text-footnote text-muted"
      onClick={onClick}
      type="button"
    >
      {isPending || latest === undefined ? (
        <>
          <Spinner size={14} /> <span className="truncate">Тестируется</span>
        </>
      ) : (
        <VerdictChip title={verdictTooltip(latest)} verdict={latest.verdict}>
          {verdictShortLabel(latest)}
        </VerdictChip>
      )}
    </button>
  );
};
