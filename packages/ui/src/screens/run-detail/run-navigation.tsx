import type { JSX } from "react";

import type { RunId, RunSummary } from "@better-judge/contract";

import { useMessages } from "../../i18n/messages.ts";
import { Kbd } from "../../kit/primitives/kbd.tsx";

export const RunNavigationFooter = ({
  nextRun,
  onNavigate,
  prevRun,
}: {
  readonly prevRun?: RunSummary;
  readonly nextRun?: RunSummary;
  readonly onNavigate: (id: RunId) => void;
}): JSX.Element => {
  const m = useMessages();
  return (
    <div className="mt-8 flex items-center justify-center gap-x-6 border-t border-rule pt-4 text-caption text-faint">
      <button
        className="hov bj-press inline-flex items-center gap-1.5 rounded-md border-0 bg-transparent px-1.5 py-1 text-caption text-faint not-disabled:hover:bg-wash enabled:hover:text-ink disabled:opacity-35"
        disabled={prevRun === undefined}
        onClick={() => {
          if (prevRun !== undefined) {
            onNavigate(prevRun.id);
          }
        }}
        title={prevRun === undefined ? m.noPrevious : m.submissionId(prevRun.id)}
        type="button"
      >
        <Kbd keys={["←"]} />
        <span>{m.previous}</span>
      </button>
      <button
        className="hov bj-press inline-flex items-center gap-1.5 rounded-md border-0 bg-transparent px-1.5 py-1 text-caption text-faint not-disabled:hover:bg-wash enabled:hover:text-ink disabled:opacity-35"
        disabled={nextRun === undefined}
        onClick={() => {
          if (nextRun !== undefined) {
            onNavigate(nextRun.id);
          }
        }}
        title={nextRun === undefined ? m.noNext : m.submissionId(nextRun.id)}
        type="button"
      >
        <span>{m.next}</span>
        <Kbd keys={["→"]} />
      </button>
    </div>
  );
};

export const findAdjacentRuns = (
  runs: readonly RunSummary[],
  currentId: RunId,
): { readonly prevRun?: RunSummary; readonly nextRun?: RunSummary } => {
  const ordered = runs.toSorted((a, b) => {
    const timeDiff = a.submittedAt - b.submittedAt;
    return timeDiff === 0 ? a.id.localeCompare(b.id, undefined, { numeric: true }) : timeDiff;
  });
  const idx = ordered.findIndex((item) => item.id === currentId);
  if (idx === -1) {
    return {};
  }
  const prevRun = ordered[idx - 1];
  const nextRun = ordered[idx + 1];
  return {
    ...(prevRun !== undefined && { prevRun }),
    ...(nextRun !== undefined && { nextRun }),
  };
};
