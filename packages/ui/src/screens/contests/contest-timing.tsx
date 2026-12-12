import type { JSX } from "react";

import type { ContestStatus, ContestSummary, DeadlineNote } from "@better-judge/contract";

import { formatShortDate, formatTimeLeft } from "../parts/format.ts";

const ONE_DAY_MS = 24 * 3600 * 1000;
const formatContestEndLabel = (
  endsAt: number | undefined,
  isClosed: boolean,
  now: number,
): string => {
  if (endsAt === undefined) {
    return "—";
  }
  return !isClosed && endsAt - now < ONE_DAY_MS
    ? formatTimeLeft(endsAt, now)
    : formatShortDate(endsAt);
};

export type ContestGroup = "closed" | "open" | "unknown" | "upcoming";
type PhaseSummary = ContestSummary & Pick<ContestStatus, "phase">;
const PHASE_GROUPS: Readonly<Record<NonNullable<ContestStatus["phase"]>, ContestGroup>> = {
  finished: "closed",
  frozen: "open",
  notStarted: "upcoming",
  running: "open",
};

export const contestGroup = (
  { startsAt, endsAt, phase }: PhaseSummary,
  now: number,
  defaultGroup: ContestGroup,
): ContestGroup => {
  if (phase !== undefined) {
    return PHASE_GROUPS[phase];
  }
  if (endsAt !== undefined && endsAt <= now) {
    return "closed";
  }
  if (startsAt !== undefined) {
    return startsAt > now ? "upcoming" : "open";
  }
  return defaultGroup;
};

export const CONTEST_GROUP_LABELS: Readonly<Record<ContestGroup, string>> = {
  upcoming: "Предстоящие",
  open: "Идут",
  closed: "Закрыты",
  unknown: "Без расписания",
};

const displayDeadline = (notes: readonly DeadlineNote[], now: number): DeadlineNote | undefined => {
  const deadlines = notes.toSorted((a, b) => a.at - b.at);
  return deadlines.find(({ at }) => at > now) ?? deadlines.at(-1);
};

const displayTime = (
  contest: ContestSummary,
  group: ContestGroup,
  { endsAt, now }: { readonly endsAt: number | undefined; readonly now: number },
): string => {
  return group === "upcoming" && contest.startsAt !== undefined
    ? formatShortDate(contest.startsAt)
    : formatContestEndLabel(endsAt, endsAt !== undefined && endsAt <= now, now);
};

export const ContestTime = ({
  contest,
  group,
  now,
  notes,
}: {
  readonly contest: ContestSummary;
  readonly group: ContestGroup;
  readonly now: number;
  readonly notes: readonly DeadlineNote[];
}): JSX.Element => {
  const deadline = displayDeadline(notes, now);
  const endsAt = deadline?.at ?? contest.endsAt;
  const remaining = endsAt === undefined ? Infinity : endsAt - now;
  const hasCountdown = group === "open" && remaining > 0 && remaining < ONE_DAY_MS;
  const label = displayTime(contest, group, { now, endsAt });
  return (
    <span className="col-span-2 col-start-2 row-start-3 mt-1.5 px-3 text-footnote text-muted md:col-span-1 md:col-start-5 md:row-start-1 md:mt-0 md:text-right md:text-body md:whitespace-nowrap">
      <span
        className={hasCountdown ? "font-semibold text-ink" : ""}
        title={deadline?.note ?? deadline?.title}
      >
        {label}
      </span>
    </span>
  );
};
