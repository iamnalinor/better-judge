import type { JSX } from "react";

import type { ContestStatus, ContestSummary, DeadlineNote } from "@better-judge/contract";

import { SkeletonBar } from "../../kit/feedback/skeletons.tsx";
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

export type ContestPhase = "closed" | "open" | "unknown" | "upcoming";
type PhaseSummary = ContestSummary & Pick<ContestStatus, "phase">;
const STATUS_PHASES: Readonly<Record<NonNullable<ContestStatus["phase"]>, ContestPhase>> = {
  finished: "closed",
  frozen: "open",
  notStarted: "upcoming",
  running: "open",
};

export const contestPhase = (
  { startsAt, endsAt, phase }: PhaseSummary,
  now: number,
  defaultPhase: ContestPhase,
): ContestPhase => {
  if (phase !== undefined) {
    return STATUS_PHASES[phase];
  }
  if (endsAt !== undefined && endsAt <= now) {
    return "closed";
  }
  if (startsAt !== undefined) {
    return startsAt > now ? "upcoming" : "open";
  }
  return defaultPhase;
};

export const displayDeadline = (
  notes: readonly DeadlineNote[],
  now: number,
): DeadlineNote | undefined => {
  const deadlines = notes.toSorted((a, b) => a.at - b.at);
  return deadlines.find(({ at }) => at > now) ?? deadlines.at(-1);
};

const CONTEST_ID_DIGITS = /^\d{1,15}$/u;

const contestNumber = (contestId: string): number | undefined =>
  CONTEST_ID_DIGITS.test(contestId) ? Number(contestId) : undefined;

/** Orders contests strictly by ID ascending: numbered contests by number, the rest by text. */
export const compareContestIds = (a: string, b: string): number => {
  const aNumber = contestNumber(a);
  const bNumber = contestNumber(b);
  if (aNumber !== undefined && bNumber !== undefined) {
    return aNumber - bNumber;
  }
  if (aNumber !== undefined) {
    return -1;
  }
  if (bNumber !== undefined) {
    return 1;
  }
  return a < b ? -1 : Number(a > b);
};

const ContestTimeSkeleton = (): JSX.Element => (
  <span
    aria-hidden="true"
    className="col-span-2 col-start-2 row-start-3 mt-1.5 flex h-lh items-center px-3 text-footnote md:col-span-1 md:col-start-5 md:row-start-1 md:mt-0 md:justify-self-end md:text-body"
    data-bj-deadline-skeleton=""
  >
    <SkeletonBar className="hidden h-3 w-20 md:block" />
  </span>
);

const ContestTimeValue = ({
  deadline,
  endsAt,
  now,
  phase,
}: {
  readonly deadline: DeadlineNote | undefined;
  readonly endsAt: number | undefined;
  readonly phase: ContestPhase;
  readonly now: number;
}): JSX.Element => {
  const remaining = endsAt === undefined ? Infinity : endsAt - now;
  const hasCountdown = phase === "open" && remaining > 0 && remaining < ONE_DAY_MS;
  const label = formatContestEndLabel(endsAt, remaining <= 0, now);
  // Below the table width there is no "Дедлайн" column to explain a dash. A cell with no date paints nothing
  // there, but keeps its line: rows with and without a date, and their skeleton, stay of one height.
  return (
    <span
      className={`col-span-2 col-start-2 row-start-3 mt-1.5 px-3 text-footnote text-muted md:col-span-1 md:col-start-5 md:row-start-1 md:mt-0 md:text-right md:text-body md:whitespace-nowrap ${endsAt === undefined ? "max-md:invisible" : ""}`}
    >
      <span
        className={hasCountdown ? "font-semibold text-ink" : ""}
        title={deadline?.note ?? deadline?.title}
      >
        {label}
      </span>
    </span>
  );
};

export const ContestTime = ({
  isLoading,
  ...props
}: {
  readonly deadline: DeadlineNote | undefined;
  readonly endsAt: number | undefined;
  readonly isLoading?: boolean;
  readonly phase: ContestPhase;
  readonly now: number;
}): JSX.Element => (isLoading === true ? <ContestTimeSkeleton /> : <ContestTimeValue {...props} />);
