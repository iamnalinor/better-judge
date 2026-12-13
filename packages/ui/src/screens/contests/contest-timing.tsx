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

// Future deadlines first, then undated rows, then elapsed deadlines.
const deadlineOrder = (at: number | undefined, now: number): number => {
  if (at === undefined) {
    return 1;
  }
  return at > now ? 0 : 2;
};

export const compareContestDeadlines = (
  a: number | undefined,
  b: number | undefined,
  now: number,
): number => {
  const order = deadlineOrder(a, now) - deadlineOrder(b, now);
  if (order !== 0 || a === undefined || b === undefined) {
    return order;
  }
  return a > now ? a - b : b - a;
};

const CONTEST_ID_DIGITS = /^\d{1,15}$/u;

const contestNumber = (contestId: string): number | undefined =>
  CONTEST_ID_DIGITS.test(contestId) ? Number(contestId) : undefined;

/** Rows with equal dates keep one order whatever order the provider used: numbered contests by number, the rest by text. */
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

export const ContestTime = ({
  deadline,
  endsAt,
  phase,
  now,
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
