import type { JSX, ReactNode } from "react";

import type { RunSummary, Verdict } from "@better-judge/contract";

import type { WorkspaceModel } from "./use-workspace-state.ts";

import { isTransitionalVerdict, VerdictChip, verdictInfo } from "../../kit/display/verdict.tsx";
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

const DOCK_STAGE: Partial<Record<Verdict["kind"], string>> = {
  Q: "В очереди",
  COMPILING: "Компиляция",
  COMPILED: "Компиляция",
  RUN: "Тестирование",
};

const formatDockProgress = ({ verdict, passedTests }: RunSummary): string => {
  const stage = DOCK_STAGE[verdict.kind] ?? verdictInfo(verdict).ru;
  return passedTests !== undefined && verdict.kind === "RUN"
    ? `${stage} · тест ${passedTests + 1}`
    : stage;
};

const DockVerdict = ({
  run,
  sending,
}: {
  readonly run: RunSummary | undefined;
  readonly sending: boolean;
}): JSX.Element => {
  if (sending || run === undefined) {
    return (
      <>
        <Spinner size={14} />
        <span className="truncate">Отправляем</span>
      </>
    );
  }
  const { verdict } = run;
  if (isTransitionalVerdict(verdict) || isWaitingVerdict(verdict)) {
    return (
      <>
        <Spinner size={14} />
        <span className="truncate">{formatDockProgress(run)}</span>
      </>
    );
  }
  const label =
    verdict.kind === "PT" && run.score !== undefined ? `${run.score}/100` : verdictShortLabel(run);
  return (
    <VerdictChip
      className="arrive"
      key={run.id}
      title={verdictTooltip(run)}
      tone={verdict.kind === "PT" ? "partial" : verdict.kind}
      verdict={verdict}
    >
      {label}
    </VerdictChip>
  );
};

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
  if (!sending && latest === undefined) {
    return null;
  }
  return (
    <button
      className="flex min-h-11 min-w-11 flex-1 items-center gap-2 border-0 bg-transparent p-0 text-left text-footnote text-muted"
      onClick={onClick}
      type="button"
    >
      <DockVerdict run={latest} sending={sending} />
    </button>
  );
};
