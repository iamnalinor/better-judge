import type { JSX } from "react";

import type {
  ContestRef,
  Language,
  ProblemSummary,
  RunId,
  RunSummary,
} from "@better-judge/contract";

import { useMessages } from "../../i18n/messages.ts";
import { FadingText } from "../../kit/display/fading-text.tsx";
import { isTransitionalVerdict, verdictInfo, VerdictText } from "../../kit/display/verdict.tsx";
import { Empty } from "../../kit/feedback/empty.tsx";
import { SkeletonBar } from "../../kit/feedback/skeletons.tsx";
import { Spinner } from "../../kit/primitives/icons.tsx";
import { Kbd } from "../../kit/primitives/kbd.tsx";
import { formatFullDate, formatShortDate } from "../parts/format.ts";
import { useRunArrowShortcuts } from "../parts/run-arrow-shortcuts.ts";
import { verdictDetailText, verdictTooltip } from "../parts/verdict-format.ts";
import { EmbeddedRunDetail } from "./embedded-run-detail.tsx";

export type SubmissionsPanelProps = {
  readonly contestRef: ContestRef;
  readonly problem?: ProblemSummary;
  readonly languages: readonly Language[];
  readonly runs: readonly RunSummary[];
  readonly openRunId: null | RunId;
  readonly onSelectRun: (id: null | RunId) => void;
  readonly editorCode: string;
};

const SUBMISSION_COLUMNS = "grid grid-cols-[5.75rem_minmax(0,1fr)_auto] gap-2 px-5";

const SubmissionsListHeader = (): JSX.Element => {
  const m = useMessages();
  return (
    <div
      className={`${SUBMISSION_COLUMNS} border-b border-[color-mix(in_srgb,var(--ink)_40%,transparent)] py-2.5 text-footnote font-semibold text-muted`}
    >
      <span>{m.numberSign}</span>
      <span>{m.verdict}</span>
      <span className="text-right">{m.sentAt}</span>
    </div>
  );
};

export const SubmissionsPanelSkeleton = (): JSX.Element => {
  const m = useMessages();
  return (
    <div
      aria-busy="true"
      aria-label={m.loadingSubmissions}
      className="min-h-0 flex-1 overflow-hidden"
      role="status"
    >
      <SubmissionsListHeader />
      {["w-24", "w-20", "w-28"].map((width) => (
        <div
          className={`${SUBMISSION_COLUMNS} items-center border-b border-rule py-3 text-subhead`}
          key={width}
        >
          <span className="flex h-lh items-center">
            <SkeletonBar className="h-3.5 w-7" />
          </span>
          <SkeletonBar className={`h-3.5 max-w-full ${width}`} />
          <SkeletonBar className="h-3.5 w-20" />
        </div>
      ))}
    </div>
  );
};

const RunRowButton = ({
  onSelect,
  run,
}: {
  readonly run: RunSummary;
  readonly onSelect: (id: RunId) => void;
}): JSX.Element => {
  const m = useMessages();
  const isTransitional = isTransitionalVerdict(run.verdict);
  const meta = verdictInfo(run.verdict, m);
  const detail = verdictDetailText(run, m);

  return (
    <button
      className={`${SUBMISSION_COLUMNS} bj-press w-full border-0 border-b border-rule bg-card py-3 text-left text-subhead not-disabled:hover:bg-wash`}
      onClick={() => {
        onSelect(run.id);
      }}
      type="button"
    >
      <span className="font-semibold whitespace-nowrap text-muted tabular-nums">{run.id}</span>
      {isTransitional ? (
        <span className="flex min-w-0 items-center gap-2 text-muted">
          <Spinner size={13} />
          <FadingText className="min-w-0">{meta.label}</FadingText>
        </span>
      ) : (
        <FadingText className="min-w-0" title={verdictTooltip(run, m)}>
          <VerdictText variant="plain" verdict={run.verdict}>
            {meta.label}
          </VerdictText>
          {detail !== null && <span className="text-ink"> · {detail}</span>}
        </FadingText>
      )}
      <span className="min-w-0 text-right text-muted">
        <FadingText className="min-w-0" title={formatFullDate(run.submittedAt, m)}>
          {formatShortDate(run.submittedAt, m)}
        </FadingText>
      </span>
    </button>
  );
};

const SubmissionsList = ({
  onSelectRun,
  ordered,
}: {
  readonly ordered: readonly RunSummary[];
  readonly onSelectRun: (id: RunId) => void;
}): JSX.Element => {
  const m = useMessages();
  if (ordered.length === 0) {
    return <Empty compact title={m.noSubmissionsYet} />;
  }
  return (
    <>
      <SubmissionsListHeader />
      {ordered.map((run) => (
        <RunRowButton key={run.id} onSelect={onSelectRun} run={run} />
      ))}
    </>
  );
};

const SubmissionsFooter = ({
  newerRun,
  olderRun,
  onSelectRun,
}: {
  readonly olderRun?: RunSummary;
  readonly newerRun?: RunSummary;
  readonly onSelectRun: (id: RunId) => void;
}): JSX.Element => {
  const m = useMessages();
  return (
    <div className="flex min-h-9 flex-none items-center justify-center gap-x-5 border-t border-rule px-5 py-1.5 text-caption text-faint">
      <button
        className="bj-press inline-flex items-center gap-1.5 rounded-md border-0 bg-transparent px-1.5 py-0.5 text-caption text-faint not-disabled:hover:bg-wash enabled:hover:text-ink disabled:opacity-35"
        disabled={olderRun === undefined}
        onClick={() => {
          if (olderRun !== undefined) {
            onSelectRun(olderRun.id);
          }
        }}
        title={olderRun === undefined ? m.noPrevious : m.submissionId(olderRun.id)}
        type="button"
      >
        <Kbd keys={["←"]} />
        <span>{m.previous}</span>
      </button>
      <button
        className="bj-press inline-flex items-center gap-1.5 rounded-md border-0 bg-transparent px-1.5 py-0.5 text-caption text-faint not-disabled:hover:bg-wash enabled:hover:text-ink disabled:opacity-35"
        disabled={newerRun === undefined}
        onClick={() => {
          if (newerRun !== undefined) {
            onSelectRun(newerRun.id);
          }
        }}
        title={newerRun === undefined ? m.noNext : m.submissionId(newerRun.id)}
        type="button"
      >
        <span>{m.next}</span>
        <Kbd keys={["→"]} />
      </button>
    </div>
  );
};

const findPanelNeighbours = (
  ordered: readonly RunSummary[],
  openRunId: null | RunId,
): {
  readonly openSummary?: RunSummary;
  readonly newerRun?: RunSummary;
  readonly olderRun?: RunSummary;
} => {
  if (openRunId === null) {
    return {};
  }
  const idx = ordered.findIndex((item) => item.id === openRunId);
  if (idx === -1) {
    return {};
  }
  const openSummary = ordered[idx];
  const newerRun = ordered[idx - 1];
  const olderRun = ordered[idx + 1];
  return {
    ...(openSummary !== undefined && { openSummary }),
    ...(newerRun !== undefined && { newerRun }),
    ...(olderRun !== undefined && { olderRun }),
  };
};

/** Problem-scoped submissions list and inline run detail panel inside ProblemWorkspace. */
export const SubmissionsPanel = ({
  contestRef,
  editorCode,
  languages,
  onSelectRun,
  openRunId,
  problem,
  runs,
}: SubmissionsPanelProps): JSX.Element => {
  const ordered = runs.toSorted((a, b) => b.submittedAt - a.submittedAt);
  const { newerRun, olderRun, openSummary } = findPanelNeighbours(ordered, openRunId);

  // The footer advertises these keys; they follow the same older/newer order as the full run page.
  useRunArrowShortcuts({
    isActive: openRunId !== null,
    ...(olderRun !== undefined && {
      onPrev: () => {
        onSelectRun(olderRun.id);
      },
    }),
    ...(newerRun !== undefined && {
      onNext: () => {
        onSelectRun(newerRun.id);
      },
    }),
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-auto">
        {openRunId === null ? (
          <SubmissionsList onSelectRun={onSelectRun} ordered={ordered} />
        ) : (
          <EmbeddedRunDetail
            contestRef={contestRef}
            editorCode={editorCode}
            languages={languages}
            onBack={() => {
              onSelectRun(null);
            }}
            runId={openRunId}
            {...(openSummary !== undefined && { initialSummary: openSummary })}
            {...(problem !== undefined && { problem })}
          />
        )}
      </div>
      {openRunId !== null && (
        <SubmissionsFooter
          onSelectRun={onSelectRun}
          {...(newerRun !== undefined && { newerRun })}
          {...(olderRun !== undefined && { olderRun })}
        />
      )}
    </div>
  );
};
