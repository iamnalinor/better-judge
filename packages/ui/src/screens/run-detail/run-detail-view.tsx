import { type JSX, useEffect, useLayoutEffect, useRef } from "react";

import {
  runId as brandRunId,
  type ContestRef,
  isProviderError,
  type RunId,
  type RunSummary,
} from "@better-judge/contract";

import { useContestApp, useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { verdictInfo } from "../../kit/display/verdict.tsx";
import { ErrorPanel } from "../../kit/feedback/error-panel.tsx";
import { RunPageSkeleton } from "../../kit/feedback/skeletons.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { Button } from "../../kit/primitives/button.tsx";
import { ChevronLeft } from "../../kit/primitives/icons.tsx";
import { Kbd } from "../../kit/primitives/kbd.tsx";
import { contestHref } from "../../router/paths.ts";
import { NotFoundView } from "../not-found/not-found-view.tsx";
import { describeUiError } from "../parts/error-view.ts";
import { parseContestRoute } from "../parts/route-params.ts";
import { firstErrorLine } from "../parts/run-detail/compiler-log.tsx";
import { RunCode, type RunCodeHandle } from "../parts/run-detail/run-code.tsx";
import { RunEvidence } from "../parts/run-detail/run-evidence.tsx";
import { RunFacts } from "../parts/run-detail/run-facts.tsx";
import { RunVerdict } from "../parts/run-detail/run-verdict.tsx";
import { useHasSession } from "../parts/session-guard.tsx";
import {
  useContestRef,
  useContestStatusQuery,
  useRunQuery,
  useRunsQuery,
} from "../parts/session-queries.ts";

export type RunDetailViewProps = {
  readonly contestId?: string;
  readonly runId?: string;
};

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

const useRunArrowShortcuts = (options: {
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

const RunNavigationFooter = ({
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
      className="not-disabled:hover:bg-wash bj-press inline-flex items-center gap-1.5 rounded-md border-0 bg-transparent px-1.5 py-1 text-caption text-faint enabled:hover:text-ink disabled:opacity-35"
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
      className="not-disabled:hover:bg-wash bj-press inline-flex items-center gap-1.5 rounded-md border-0 bg-transparent px-1.5 py-1 text-caption text-faint enabled:hover:text-ink disabled:opacity-35"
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

const findAdjacentRuns = (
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

const RunErrorState = ({
  basePath,
  contestId,
  error,
  onRetry,
  rawRunId,
}: {
  readonly basePath: string;
  readonly contestId: string;
  readonly rawRunId: string;
  readonly error: unknown;
  readonly onRetry: () => void;
}): JSX.Element => {
  if (isProviderError(error) && error.kind === "notFound") {
    return (
      <NotFoundView
        actionLabel="Все посылки"
        actionTo={contestHref.runs(basePath, contestId)}
        note={`Посылки №${rawRunId} в контесте ${contestId} нет.`}
        title="Посылка не найдена"
      />
    );
  }
  const copy = describeUiError(error);
  return (
    <main className={`${LAYOUT_PAGE} pt-8 pb-24`}>
      <ErrorPanel
        actions={
          <Button onClick={onRetry} variant="primary">
            Повторить
          </Button>
        }
        description={copy.description}
        summary={copy.summary}
        title={copy.title}
      />
    </main>
  );
};

const RunDetailBody = ({
  brandedRunId,
  contestId,
  contestRef,
}: {
  readonly contestId: string;
  readonly contestRef: ContestRef;
  readonly brandedRunId: RunId;
}): JSX.Element => {
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const Link = router.Link;
  const runCodeRef = useRef<RunCodeHandle>(null);

  const statusQuery = useContestStatusQuery(contestRef);
  const runsQuery = useRunsQuery(contestRef);
  const runQuery = useRunQuery(contestRef, brandedRunId, { poll: true });
  const { nextRun, prevRun } = findAdjacentRuns(runsQuery.data ?? [], brandedRunId);
  const activeRun = runQuery.data;

  useEffect(() => {
    document.title =
      activeRun === undefined ? "Посылка · Better Judge" : `Посылка ${activeRun.id} · Better Judge`;
  }, [activeRun]);

  useLayoutEffect(() => {
    const line = activeRun?.verdict.kind === "CE" ? firstErrorLine(activeRun.compilerLog) : null;
    if (line === null) {
      runCodeRef.current?.clear();
    } else {
      runCodeRef.current?.highlight(line);
    }
  }, [activeRun?.compilerLog, activeRun?.id, activeRun?.verdict.kind]);

  const goToRun = (targetId: RunId): void => {
    void navigate(contestHref.run(router.basePath, contestId, targetId));
  };

  useRunArrowShortcuts({
    isActive: activeRun !== undefined,
    ...(prevRun !== undefined && {
      onPrev: () => {
        goToRun(prevRun.id);
      },
    }),
    ...(nextRun !== undefined && {
      onNext: () => {
        goToRun(nextRun.id);
      },
    }),
  });

  if (runQuery.isPending) {
    return <RunPageSkeleton />;
  }
  if (runQuery.isError) {
    return (
      <RunErrorState
        basePath={router.basePath}
        contestId={contestId}
        error={runQuery.error}
        onRetry={() => {
          void runQuery.refetch();
        }}
        rawRunId={brandedRunId}
      />
    );
  }

  const run = runQuery.data;
  const problem = statusQuery.data?.problems.find((item) => item.id === run.problemId);
  const language = statusQuery.data?.languages.find((item) => item.id === run.languageId);

  return (
    <main className={`${LAYOUT_PAGE} pt-4 pb-24 sm:pt-8`}>
      <nav
        aria-label="Навигация"
        className="flex min-h-10 items-center gap-1.5 text-footnote text-muted"
      >
        <Link
          className="bj-quiet flex items-center gap-1"
          to={contestHref.runs(router.basePath, contestId)}
        >
          <ChevronLeft size={14} />
          Мои посылки
        </Link>
        <span aria-hidden="true" className="text-faint">
          /
        </span>
        <span className="text-ink">{run.id}</span>
      </nav>
      <h1 className="m-0 mt-2 mb-6 sm:mt-3">
        <span className="sr-only">Посылка {run.id}: </span>
        <RunVerdict run={run} size="page" />
      </h1>
      <RunFacts
        contestId={contestId}
        run={run}
        size="page"
        {...(language !== undefined && { language })}
        {...(problem !== undefined && { problem })}
      />
      <div className="mt-10 flex flex-col gap-10 empty:hidden">
        <RunEvidence
          contestRef={contestRef}
          onJumpLine={(line) => {
            runCodeRef.current?.reveal(line);
          }}
          run={run}
          size="page"
        />
      </div>
      {run.source !== undefined && (
        <div className="mt-10">
          <RunCode code={run.source} key={run.id} ref={runCodeRef} size="page" />
        </div>
      )}
      <RunNavigationFooter
        onNavigate={goToRun}
        {...(nextRun !== undefined && { nextRun })}
        {...(prevRun !== undefined && { prevRun })}
      />
      <p className="sr-only">{verdictInfo(run.verdict).ru}</p>
    </main>
  );
};

/** Full-page submission detail view with active polling, protocol inspection, and keyboard navigation. */
export const RunDetailView = ({
  contestId: contestIdProp,
  runId: runIdProp,
}: RunDetailViewProps): JSX.Element | null => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const parsedRoute = parseContestRoute(router.useLocation().pathname, router.basePath);
  const contestId = contestIdProp ?? parsedRoute.contestId ?? app.defaultContestId;
  const rawRunId = runIdProp ?? parsedRoute.runId;
  const contestRef = useContestRef(contestId);
  const hasSession = useHasSession(contestRef);

  if (contestId === undefined || contestRef === undefined || rawRunId === undefined) {
    return <NotFoundView title="Посылка не найдена" />;
  }
  return hasSession ? (
    <RunDetailBody
      brandedRunId={brandRunId(rawRunId)}
      contestId={contestId}
      contestRef={contestRef}
    />
  ) : null;
};
