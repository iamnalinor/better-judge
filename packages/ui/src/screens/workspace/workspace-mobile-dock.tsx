import type { JSX, ReactNode } from "react";

import type { Verdict } from "@better-judge/contract";

import type { WorkspaceModel } from "./use-workspace-state.ts";

import { type Messages, useMessages } from "../../i18n/messages.ts";
import { FadingText } from "../../kit/display/fading-text.tsx";
import { isTransitionalVerdict, VerdictChip, verdictInfo } from "../../kit/display/verdict.tsx";
import { Spinner } from "../../kit/primitives/icons.tsx";
import { type ProblemResult, resultLabel, resultTooltip } from "../parts/problem-results.ts";
import { isWaitingVerdict } from "../parts/verdict-format.ts";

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

const dockStage = (m: Messages): Partial<Record<Verdict["kind"], string>> => ({
  Q: m.verdictQ,
  COMPILING: m.compiling,
  COMPILED: m.compiling,
  RUN: m.testing,
});

const formatDockProgress = (m: Messages, { verdict, passedTests }: ProblemResult): string => {
  const stage = dockStage(m)[verdict.kind] ?? verdictInfo(verdict, m).label;
  return passedTests !== undefined && verdict.kind === "RUN"
    ? m.testStage(stage, passedTests + 1)
    : stage;
};

const DockVerdict = ({
  run,
  sending,
}: {
  readonly run: ProblemResult | undefined;
  readonly sending: boolean;
}): JSX.Element => {
  const m = useMessages();
  if (sending || run === undefined) {
    return (
      <>
        <Spinner size={14} />
        <FadingText className="min-w-0">{m.submitting}</FadingText>
      </>
    );
  }
  const { verdict } = run;
  if (isTransitionalVerdict(verdict) || isWaitingVerdict(verdict)) {
    return (
      <>
        <Spinner size={14} />
        <FadingText className="min-w-0">{formatDockProgress(m, run)}</FadingText>
      </>
    );
  }
  const label = resultLabel(run, m);
  return (
    <VerdictChip
      className="arrive"
      key={run.id}
      title={resultTooltip(run, m)}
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
  const result =
    model.activeProblemId === undefined
      ? undefined
      : (model.sidebar.results.get(model.activeProblemId) ?? undefined);
  if (!sending && result === undefined) {
    return null;
  }
  return (
    <button
      className="flex min-h-11 min-w-11 flex-1 items-center gap-2 border-0 bg-transparent p-0 text-left text-footnote text-muted [&>svg]:shrink-0"
      onClick={onClick}
      type="button"
    >
      <DockVerdict run={result} sending={sending} />
    </button>
  );
};
