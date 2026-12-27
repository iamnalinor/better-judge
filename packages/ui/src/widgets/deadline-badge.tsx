import type { JSX } from "react";

import {
  type ContestSession,
  type DeadlineNote,
  type DeadlinePublication,
  type ProblemId,
  problemId,
} from "@better-judge/contract";

import { useSession } from "../app/contest-app-provider.tsx";
import { Clock } from "../kit/primitives/icons.tsx";
import { DeadlineInfo, visiblePublication } from "../screens/parts/deadline-info.tsx";
import { formatDeadlineDate, formatHms } from "../screens/parts/format.ts";
import {
  useContestStatusQuery,
  useDeadlinesQuery,
  useVariantQuery,
} from "../screens/parts/session-queries.ts";
import { useContestRoute } from "../screens/parts/use-contest-route.ts";
import { useNow } from "../screens/parts/use-now.ts";

export type DeadlineBadgeProps = {
  readonly contestId?: string;
  readonly compact?: boolean;
  readonly className?: string;
};

const ONE_DAY_MS = 24 * 3600 * 1000;

type DeadlineDisplay = {
  readonly label: string;
  readonly tooltip: string;
  readonly isUrgent: boolean;
};

const pickActiveNote = (
  notes: readonly DeadlineNote[],
  nowMs: number,
): undefined | { readonly note: DeadlineNote; readonly isUpcoming: boolean } => {
  const sorted = notes.toSorted((a, b) => a.at - b.at);
  const upcoming = sorted.find((item) => item.at > nowMs);
  if (upcoming !== undefined) {
    return { note: upcoming, isUpcoming: true };
  }
  const latestPast = sorted.at(-1);
  return latestPast === undefined ? undefined : { note: latestPast, isUpcoming: false };
};

const buildTooltip = (note: DeadlineNote): string => {
  const full = formatDeadlineDate(note, "full");
  return note.note !== undefined && note.note.length > 0
    ? `${note.title} (${full}) — ${note.note}`
    : `${note.title} (${full})`;
};

const formatContestDeadline = ({
  note,
  isUpcoming,
  isCompact,
  remainingMs,
}: {
  readonly note: DeadlineNote;
  readonly isUpcoming: boolean;
  readonly isCompact: boolean;
  readonly remainingMs: number;
}): string => {
  if (!isUpcoming) {
    return isCompact ? "Дедлайн прошёл" : `Дедлайн был ${formatDeadlineDate(note, "long")}`;
  }
  if (remainingMs < ONE_DAY_MS) {
    const time = formatHms(Math.ceil(remainingMs / 1000));
    return isCompact ? time : `Осталось ${time}`;
  }
  return isCompact
    ? `до ${formatDeadlineDate(note, "short")}`
    : `До ${formatDeadlineDate(note, "long")}`;
};

const formatStandardDeadline = ({
  isCompact,
  isUpcoming,
  note,
  remainingMs,
}: {
  readonly isCompact: boolean;
  readonly isUpcoming: boolean;
  readonly note: DeadlineNote;
  readonly remainingMs: number;
}): DeadlineDisplay => {
  const tooltip = buildTooltip(note);
  if (note.title === "Дедлайн" && note.problemId === undefined) {
    return {
      isUrgent: isUpcoming && remainingMs < ONE_DAY_MS,
      label: formatContestDeadline({ note, isUpcoming, isCompact, remainingMs }),
      tooltip,
    };
  }
  if (isUpcoming && remainingMs < ONE_DAY_MS) {
    const timeText = formatHms(Math.ceil(remainingMs / 1000));
    return {
      label: isCompact ? `${note.title} · ${timeText}` : `${note.title}: осталось ${timeText}`,
      tooltip,
      isUrgent: true,
    };
  }
  return {
    label: `${note.title} · ${formatDeadlineDate(note, "short")}`,
    tooltip,
    isUrgent: false,
  };
};

const formatDeadlineDisplay = (
  notes: readonly DeadlineNote[],
  nowMs: number,
  isCompact: boolean,
): DeadlineDisplay | undefined => {
  const picked = pickActiveNote(notes, nowMs);
  if (picked === undefined) {
    return undefined;
  }
  const { isUpcoming, note } = picked;
  const customLabel = note.formatHeaderLabel?.(nowMs) ?? note.headerLabel;
  if (customLabel !== undefined) {
    return { isUrgent: false, label: customLabel, tooltip: buildTooltip(note) };
  }
  return formatStandardDeadline({
    isCompact,
    isUpcoming,
    note,
    remainingMs: note.at - nowMs,
  });
};

const visibleDeadlines = (
  notes: readonly DeadlineNote[],
  problem: ProblemId | undefined,
  variant: readonly ProblemId[] | undefined,
) => {
  if (problem !== undefined) {
    const own = notes.filter((note) => note.problemId === problem);
    return own.length === 0 ? notes.filter((note) => note.problemId === undefined) : own;
  }
  return variant === undefined || variant.length === 0
    ? notes
    : notes.filter((note) => note.problemId === undefined || variant.includes(note.problemId));
};

const useDeadlineContext = (contestIdProp: string | undefined) => {
  const { contestRef, parsedRoute } = useContestRoute(contestIdProp);
  const session = useSession(contestRef);
  const loaded = useDeadlinesQuery(contestRef).data;
  const notes = loaded ?? [];
  const publication = visiblePublication(session?.publication, loaded);
  const isActive = contestRef !== undefined && session?.deadlines !== undefined && notes.length > 0;
  const id = parsedRoute.contestId === contestRef?.contestId ? parsedRoute.problemId : undefined;
  return { contestRef, isActive, notes, id, session, publication };
};

const deadlineScope = (
  session: ContestSession | undefined,
  id: string | undefined,
  isActive: boolean,
) => {
  const problem =
    id === undefined || session?.publication === undefined ? undefined : problemId(id);
  const shouldLoadVariant =
    isActive &&
    problem === undefined &&
    session?.publication !== undefined &&
    session.variant !== undefined;
  return { problem, shouldLoadVariant };
};

const useDeadlineBadgeDisplay = (contestIdProp: string | undefined, isCompact: boolean) => {
  const { contestRef, isActive, notes, id, session, publication } =
    useDeadlineContext(contestIdProp);
  const statusQuery = useContestStatusQuery(isActive ? contestRef : undefined);
  const { problem, shouldLoadVariant } = deadlineScope(session, id, isActive);
  const variant = useVariantQuery(shouldLoadVariant ? contestRef : undefined);
  const now = useNow(isActive || publication !== undefined, isActive ? 1000 : 60_000);
  const nowMs = now + (statusQuery.data?.clockOffsetMs ?? 0);
  const display =
    !isActive || (shouldLoadVariant && variant.isPending)
      ? undefined
      : formatDeadlineDisplay(visibleDeadlines(notes, problem, variant.data), nowMs, isCompact);
  return { display, publication, now };
};

const badgeLabel = (
  display: DeadlineDisplay | undefined,
  publication: DeadlinePublication | undefined,
) => {
  if (publication?.kind === "none") {
    return "Без срока";
  }
  return publication?.kind === "unknown" ? "Дедлайн неизвестен" : display?.label;
};

/** Header deadline indicator driven by session.deadlines and the contest clock. */
export const DeadlineBadge = ({
  className = "",
  compact = false,
  contestId: contestIdProp,
}: DeadlineBadgeProps): JSX.Element | null => {
  const { display, publication, now } = useDeadlineBadgeDisplay(contestIdProp, compact);
  const label = badgeLabel(display, publication);
  if (label === undefined) {
    return null;
  }

  return (
    <span
      className={`${className === "" ? "inline-flex" : ""} min-w-0 items-center gap-1.5 text-footnote font-normal xl:whitespace-nowrap ${
        display?.isUrgent === true ? "text-ink" : "text-muted"
      } ${className}`.trim()}
      title={display?.tooltip}
    >
      <Clock className="shrink-0" size={14} />
      <span>{label}</span>
      <DeadlineInfo now={now} state={publication} />
    </span>
  );
};
