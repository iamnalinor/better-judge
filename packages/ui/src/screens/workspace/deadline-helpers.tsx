import type { JSX } from "react";

import type { DeadlineNote, ProblemId } from "@better-judge/contract";

import { type Messages, useMessages } from "../../i18n/messages.ts";
import { Tip } from "../../kit/overlays/tooltip.tsx";
import { Clock } from "../../kit/primitives/icons.tsx";
import {
  formatDeadlineDate,
  formatDeadlineNote,
  formatElapsedAgo,
  formatTimeLeft,
} from "../parts/format.ts";
import { useNow } from "../parts/use-now.ts";

/** Filters contest-wide and problem-specific notes and sorts chronologically by timestamp. */
export const sortDeadlinesForProblem = (
  notes: readonly DeadlineNote[],
  problemId: ProblemId,
): readonly DeadlineNote[] =>
  notes
    .filter((note) => note.problemId === undefined || note.problemId === problemId)
    .toSorted((a, b) => a.at - b.at);

/**
Finds the latest passed note with `blocksSubmission` for this problem or contest.
The standard deadline uses the prototype tooltip. Custom titles keep provider wording.
*/
export const formatBlockingDeadlineNotice = (
  notes: readonly DeadlineNote[],
  problemId: ProblemId,
  { nowMs, m }: { readonly nowMs: number; readonly m: Messages },
): null | string => {
  const passedBlocking = sortDeadlinesForProblem(notes, problemId).filter(
    (note) => note.blocksSubmission === true && note.at <= nowMs,
  );
  const latest = passedBlocking.at(-1);
  if (latest === undefined) {
    return null;
  }
  const elapsed = formatElapsedAgo(latest.at, nowMs, m);
  const moment = nowMs - latest.at < 86_400_000 ? elapsed : formatDeadlineDate(latest, "long", m);
  return latest.title === undefined
    ? m.wasDue(moment)
    : `${latest.title} · ${formatDeadlineDate(latest, "short", m)} (${elapsed})`;
};

export type DeadlineStripProps = {
  readonly notes: readonly DeadlineNote[];
  readonly problemId: ProblemId;
  readonly nowMs: number;
  readonly clockOffsetMs?: number | undefined;
};

const DeadlineStripBadges = ({
  clockOffsetMs,
  nowMs,
  sorted,
}: {
  readonly clockOffsetMs?: number | undefined;
  readonly nowMs: number;
  readonly sorted: readonly DeadlineNote[];
}): JSX.Element => {
  const m = useMessages();
  const hasImminentDeadline =
    clockOffsetMs !== undefined &&
    sorted.some((item) => item.at > nowMs && item.at - nowMs < 86_400_000);
  const tickedNow = useNow(hasImminentDeadline, 1000) + (clockOffsetMs ?? 0);
  const effectiveNow = hasImminentDeadline ? tickedNow : nowMs;
  return (
    <div className="flex flex-wrap gap-2">
      {sorted.map((item, idx) => {
        const isPast = item.at <= effectiveNow;
        const timing = isPast
          ? formatElapsedAgo(item.at, effectiveNow, m)
          : formatTimeLeft(item.at, effectiveNow, m);
        const badge = (
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-caption ${isPast ? "border-rule bg-wash2 text-muted" : "border-rule2 bg-card text-ink"}`}
          >
            <Clock size={12} />
            <span className="font-semibold">{item.title ?? m.deadline}</span>
            <span className="text-muted">· {formatDeadlineDate(item, "short", m)}</span>
            <span className="text-faint tabular-nums">({timing})</span>
          </span>
        );
        const key = `${item.at}-${item.title ?? ""}-${idx}`;
        const detail = formatDeadlineNote(item, m);
        return detail !== undefined && detail.length > 0 ? (
          <Tip key={key} label={detail}>
            {badge}
          </Tip>
        ) : (
          <span key={key}>{badge}</span>
        );
      })}
    </div>
  );
};

/** Renders sorted provider deadline notes without interpreting scoring mechanics or inflecting titles. */
export const DeadlineStrip = ({
  clockOffsetMs,
  notes,
  nowMs,
  problemId,
}: DeadlineStripProps): JSX.Element | null => {
  const sorted = sortDeadlinesForProblem(notes, problemId);
  if (sorted.length === 1 && sorted[0]?.title === undefined && sorted[0]?.problemId === undefined) {
    return null;
  }
  if (sorted.length === 0) {
    return null;
  }
  return <DeadlineStripBadges clockOffsetMs={clockOffsetMs} nowMs={nowMs} sorted={sorted} />;
};
