import { type JSX, useLayoutEffect, useRef } from "react";

import type { ProblemId, ProblemSummary } from "@better-judge/contract";

import type { ProblemResult } from "../parts/problem-results.ts";
import type { SidebarResults } from "./use-sidebar-results.ts";

import { useMessages } from "../../i18n/messages.ts";
import { RetryButton } from "../../kit/primitives/button.tsx";
import { PanelClose, PanelOpen } from "../../kit/primitives/icons.tsx";
import { CopyIcon } from "../parts/copy-icon.tsx";
import { useProblemListGutter } from "./problem-list-gutter.ts";
import { ProblemRow, RailItem } from "./problem-list.tsx";

export type WorkspaceSidebarProps = {
  readonly problems: readonly ProblemSummary[];
  readonly activeProblemId?: ProblemId;
  readonly sidebar: SidebarResults;
  readonly isOpen: boolean;
  readonly isResizing: boolean;
  readonly width: number;
  readonly onToggleOpen: () => void;
  readonly onPick: (id: ProblemId) => void;
};

const scrollVertical = (list: HTMLElement, item: DOMRect, bounds: DOMRect): void => {
  const top = bounds.top + list.clientTop;
  const bottom = top + list.clientHeight;
  if (item.top < top) {
    list.scrollBy({ top: item.top - top });
  } else if (item.bottom > bottom) {
    list.scrollBy({ top: item.bottom - bottom });
  }
};

const scrollHorizontal = (list: HTMLElement, item: DOMRect, bounds: DOMRect): void => {
  const { paddingLeft, paddingRight } = getComputedStyle(list);
  const viewportLeft = bounds.left + list.clientLeft;
  const left = viewportLeft + Number(paddingLeft.replace(/px$/u, ""));
  const right = viewportLeft + list.clientWidth - Number(paddingRight.replace(/px$/u, ""));
  if (item.left < left) {
    list.scrollBy({ left: item.left - left });
  } else if (item.right > right) {
    list.scrollBy({ left: item.right - right });
  }
};

const useKeepProblemVisible = (
  activeProblemId: ProblemId | undefined,
  isHorizontal: boolean,
  {
    activeIndex,
    isListOpen = true,
  }: {
    readonly activeIndex?: number;
    readonly isListOpen?: boolean;
  } = {},
) => {
  const listRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list === null) {
      return;
    }
    const active =
      activeIndex === undefined
        ? list.querySelector('[aria-current="true"]')
        : list.children.item(activeIndex);
    if (active === null) {
      return;
    }
    const bounds = list.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    const scroll = isHorizontal ? scrollHorizontal : scrollVertical;
    scroll(list, item, bounds);
  }, [activeProblemId, isHorizontal, isListOpen, activeIndex]);
  return listRef;
};

export const WorkspaceSidebar = ({
  activeProblemId,
  isOpen,
  isResizing,
  sidebar,
  onPick,
  onToggleOpen,
  problems,
  width,
}: WorkspaceSidebarProps): JSX.Element => {
  const m = useMessages();
  const activeIndex = problems.findIndex(({ id }) => id === activeProblemId);
  const listRef = useKeepProblemVisible(activeProblemId, false, {
    activeIndex,
    isListOpen: isOpen,
  });
  useProblemListGutter(listRef, { problems, active: activeProblemId, isOpen });
  return (
    <aside
      aria-label={m.problems}
      className="list-pane relative flex min-h-0 flex-none flex-col overflow-hidden rounded-lg border border-rule bg-card"
      data-bj-problem-list="pane"
      data-open={isOpen}
      data-resizing={isResizing ? "true" : undefined}
      style={{ width: isOpen ? width : 56 }}
    >
      <div
        aria-hidden={!isOpen}
        className="list-full absolute inset-y-0 left-0 flex flex-col"
        data-bj-problem-list="full"
        inert={!isOpen}
        style={{ width: width - 2 }}
      >
        <div className="flex h-11 flex-none items-center border-b border-rule pr-2 pl-5">
          <span className="flex-1 text-footnote font-semibold text-muted">{m.problems}</span>
          <SidebarToggle isOpen onToggle={onToggleOpen} />
        </div>
        <section
          className="relative min-h-0 flex-1 overflow-auto"
          data-bj-problem-scroll=""
          ref={isOpen ? listRef : undefined}
        >
          <ProblemEntries {...{ activeProblemId, sidebar, onPick, problems }} />
          {!sidebar.isPending && sidebar.failure !== undefined && (
            <SidebarDiagnostics failure={sidebar.failure} />
          )}
        </section>
      </div>
      <div
        aria-hidden={isOpen}
        className="list-rail absolute inset-y-0 left-0 flex w-[54px] flex-col"
        data-bj-problem-list="rail"
        inert={isOpen}
      >
        <div className="flex h-11 flex-none items-center justify-center border-b border-rule">
          <SidebarToggle isOpen={false} onToggle={onToggleOpen} />
        </div>
        <section
          className="relative min-h-0 flex-1 overflow-auto"
          data-bj-problem-scroll=""
          ref={isOpen ? undefined : listRef}
        >
          <ProblemEntries {...{ activeProblemId, sidebar, onPick, problems }} rail />
        </section>
      </div>
    </aside>
  );
};

const SidebarToggle = ({
  isOpen,
  onToggle,
}: {
  readonly isOpen: boolean;
  readonly onToggle: () => void;
}): JSX.Element => {
  const m = useMessages();
  return (
    <button
      aria-label={isOpen ? m.collapse : m.expand}
      className="hov bj-press flex size-8 items-center justify-center rounded-md border-0 bg-transparent text-muted not-disabled:hover:bg-wash"
      data-bj-control="list-toggle"
      onClick={onToggle}
      type="button"
    >
      {isOpen ? <PanelClose size={18} /> : <PanelOpen size={18} />}
    </button>
  );
};

const ProblemEntries = ({
  activeProblemId,
  sidebar,
  onPick,
  problems,
  rail = false,
}: {
  readonly activeProblemId: ProblemId | undefined;
  readonly sidebar: SidebarResults;
  readonly onPick: (id: ProblemId) => void;
  readonly problems: readonly ProblemSummary[];
  readonly rail?: boolean;
}): JSX.Element => (
  <>
    {problems.map((problem) => {
      const result = sidebar.results.get(problem.id) ?? undefined;
      const isCurrent = problem.id === activeProblemId;
      const props = {
        problem,
        isCurrent,
        isPlaceholder: isCurrent ? sidebar.isActivePending : sidebar.isPending,
        isResultUnavailable:
          sidebar.unavailable.has(problem.id) ||
          (sidebar.areRunsUnavailable && result === undefined),
        onPick,
        ...(result !== undefined && { result }),
      };
      return rail ? (
        <RailItem key={problem.id} {...props} />
      ) : (
        <ProblemRow key={problem.id} {...props} />
      );
    })}
  </>
);

const SidebarDiagnostics = ({
  failure,
}: {
  readonly failure: NonNullable<SidebarResults["failure"]>;
}): JSX.Element => {
  const m = useMessages();
  const diagnosticRef = useRef<HTMLElement>(null);
  return (
    <div className="space-y-2 px-3 py-2 text-caption" role="alert">
      <p className="m-0 text-bad">{failure.headline}</p>
      <div className="flex items-start gap-1">
        <code
          className="min-w-0 flex-1 font-mono wrap-break-word whitespace-pre-wrap text-muted"
          ref={diagnosticRef}
        >
          {failure.diagnostic}
        </code>
        <CopyIcon
          compact
          copySource={diagnosticRef}
          text={failure.diagnostic}
          title={m.copyError}
        />
      </div>
      <RetryButton
        onClick={failure.retry}
        retryAt={failure.retryAt}
        size="sm"
        variant="secondary"
      />
    </div>
  );
};

export const MobileProblemStrip = ({
  activeProblemId,
  results,
  onPick,
  problems,
}: {
  readonly problems: readonly ProblemSummary[];
  readonly activeProblemId?: ProblemId;
  readonly results: ReadonlyMap<ProblemId, null | ProblemResult>;
  readonly onPick: (id: ProblemId) => void;
}): JSX.Element => {
  const m = useMessages();
  const listRef = useKeepProblemVisible(activeProblemId, true);
  return (
    <nav
      aria-label={m.problems}
      className="flex min-h-[58px] scrollbar-none items-center gap-1 overflow-x-auto overflow-y-hidden rounded-lg border border-rule bg-card px-3 py-1.5"
      data-toasts-below=""
      ref={listRef}
    >
      {problems.map((item) => {
        const result = results.get(item.id);
        return (
          <RailItem
            horizontal
            isCurrent={item.id === activeProblemId}
            key={item.id}
            onPick={onPick}
            problem={item}
            {...(result !== undefined && { result })}
          />
        );
      })}
    </nav>
  );
};
