import type { JSX } from "react";

import type { DeadlineNote, ProblemId } from "@better-judge/contract";

import { Tip } from "../../kit/overlays/tooltip.tsx";
import { Clock } from "../../kit/primitives/icons.tsx";
import {
  formatDayMonthTime,
  formatElapsedAgo,
  formatShortDate,
  formatTimeLeft,
} from "../parts/format.ts";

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
  nowMs: number,
): null | string => {
  const passedBlocking = sortDeadlinesForProblem(notes, problemId).filter(
    (note) => note.blocksSubmission === true && note.at <= nowMs,
  );
  const latest = passedBlocking.at(-1);
  if (latest === undefined) {
    return null;
  }
  const elapsed = formatElapsedAgo(latest.at, nowMs);
  const moment = nowMs - latest.at < 86_400_000 ? elapsed : formatDayMonthTime(latest.at);
  return latest.title === "Дедлайн"
    ? `Дедлайн был ${moment}`
    : `${latest.title} · ${formatShortDate(latest.at)} (${elapsed})`;
};

export type DeadlineStripProps = {
  readonly notes: readonly DeadlineNote[];
  readonly problemId: ProblemId;
  readonly nowMs: number;
};

/** Renders sorted provider deadline notes without interpreting scoring mechanics or inflecting titles. */
export const DeadlineStrip = ({
  notes,
  nowMs,
  problemId,
}: DeadlineStripProps): JSX.Element | null => {
  const sorted = sortDeadlinesForProblem(notes, problemId);
  if (sorted.length === 1 && sorted[0]?.title === "Дедлайн" && sorted[0].problemId === undefined) {
    return null;
  }
  if (sorted.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {sorted.map((item, idx) => {
        const isPast = item.at <= nowMs;
        const timing = isPast ? formatElapsedAgo(item.at, nowMs) : formatTimeLeft(item.at, nowMs);
        const badge = (
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-caption ${isPast ? "border-rule bg-wash2 text-muted" : "border-rule2 bg-card text-ink"}`}
          >
            <Clock size={12} />
            <span className="font-semibold">{item.title}</span>
            <span className="text-muted">· {formatShortDate(item.at)}</span>
            <span className="text-faint tabular-nums">({timing})</span>
          </span>
        );
        const key = `${item.at}-${item.title}-${idx}`;
        return item.note !== undefined && item.note.length > 0 ? (
          <Tip key={key} label={item.note}>
            {badge}
          </Tip>
        ) : (
          <span key={key}>{badge}</span>
        );
      })}
    </div>
  );
};
