import { type JSX, useEffect } from "react";

import type { RunId, RunSummary } from "@better-judge/contract";

import { Kbd } from "../../kit/primitives/kbd.tsx";

const isEditableTarget = (target: EventTarget | null): boolean => {
  if (target instanceof Element && target.closest("[data-run-scroll]") !== null) {
    return true;
  }
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
};

export const useRunArrowShortcuts = (options: {
  readonly isActive: boolean;
  readonly onPrev?: () => void;
  readonly onNext?: () => void;
}): void => {
  const { isActive, onNext, onPrev } = options;
  useEffect(() => {
    if (!isActive) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
        return;
      }
      if (
        (event.key !== "ArrowLeft" && event.key !== "ArrowRight") ||
        isEditableTarget(event.target)
      ) {
        return;
      }
      const action = event.key === "ArrowLeft" ? onPrev : onNext;
      if (action === undefined) {
        return;
      }
      event.preventDefault();
      action();
    };
    globalThis.addEventListener("keydown", handleKeyDown);
    return () => {
      globalThis.removeEventListener("keydown", handleKeyDown);
    };
  }, [isActive, onNext, onPrev]);
};

export const RunNavigationFooter = ({
  nextRun,
  onNavigate,
  prevRun,
}: {
  readonly prevRun?: RunSummary;
  readonly nextRun?: RunSummary;
  readonly onNavigate: (id: RunId) => void;
}): JSX.Element => (
  <div className="mt-8 flex items-center justify-center gap-x-6 border-t border-rule pt-4 text-caption text-faint">
    <button
      className="bj-press inline-flex items-center gap-1.5 rounded-md border-0 bg-transparent px-1.5 py-1 text-caption text-faint not-disabled:hover:bg-wash enabled:hover:text-ink disabled:opacity-35"
      disabled={prevRun === undefined}
      onClick={() => {
        if (prevRun !== undefined) {
          onNavigate(prevRun.id);
        }
      }}
      title={prevRun === undefined ? "Предыдущей посылки нет" : `Посылка ${prevRun.id}`}
      type="button"
    >
      <Kbd keys={["←"]} />
      <span>Предыдущая</span>
    </button>
    <button
      className="bj-press inline-flex items-center gap-1.5 rounded-md border-0 bg-transparent px-1.5 py-1 text-caption text-faint not-disabled:hover:bg-wash enabled:hover:text-ink disabled:opacity-35"
      disabled={nextRun === undefined}
      onClick={() => {
        if (nextRun !== undefined) {
          onNavigate(nextRun.id);
        }
      }}
      title={nextRun === undefined ? "Следующей посылки нет" : `Посылка ${nextRun.id}`}
      type="button"
    >
      <span>Следующая</span>
      <Kbd keys={["→"]} />
    </button>
  </div>
);

export const findAdjacentRuns = (
  runs: readonly RunSummary[],
  currentId: RunId,
): { readonly prevRun?: RunSummary; readonly nextRun?: RunSummary } => {
  const ordered = runs.toSorted((a, b) => a.submittedAt - b.submittedAt);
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
