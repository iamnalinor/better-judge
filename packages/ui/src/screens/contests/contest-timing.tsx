import type { JSX } from "react";

import {
  type ContestStatus,
  type ContestSummary,
  type DeadlineNote,
  type DeadlinePublication,
  formatMoscowDeadline,
} from "@better-judge/contract";

import { type Messages, useMessages } from "../../i18n/messages.ts";
import { SkeletonBar } from "../../kit/feedback/skeletons.tsx";
import { DeadlineInfo } from "../parts/deadline-info.tsx";
import { formatDeadlineDate, formatDeadlineNote, formatTimeLeft } from "../parts/format.ts";

const ONE_DAY_MS = 24 * 3600 * 1000;
type ContestTimeProps = {
  readonly deadline: DeadlineNote | undefined;
  readonly publication: DeadlinePublication | undefined;
  readonly endsAt: number | undefined;
  readonly phase: ContestPhase;
  readonly now: number;
};

export const isCountingDown = (at: number | undefined, now: number): boolean =>
  at !== undefined && at > now && at - now < ONE_DAY_MS;

const contestEndLabel = (m: Messages, { deadline, endsAt, now, publication }: ContestTimeProps) => {
  if (endsAt !== undefined) {
    if (isCountingDown(endsAt, now)) {
      return formatTimeLeft(endsAt, now, m);
    }
    return deadline === undefined
      ? formatMoscowDeadline(endsAt, "short", m.locale)
      : formatDeadlineDate(deadline, "short", m);
  }
  return publication?.kind === "none" ? m.noDeadline : "—";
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

const ContestTimeValue = (props: ContestTimeProps): JSX.Element => {
  const m = useMessages();
  const { deadline, endsAt, now, phase, publication } = props;
  const hasCountdown = phase === "open" && isCountingDown(endsAt, now);
  const isEmpty = endsAt === undefined && publication === undefined;
  // Below the table width there is no "Дедлайн" column to explain a dash. A cell with no date paints nothing
  // there, but keeps its line: rows with and without a date, and their skeleton, stay of one height.
  return (
    <span
      className={`col-span-2 col-start-2 row-start-3 mt-1.5 flex items-center gap-1.5 px-3 text-footnote text-muted md:col-span-1 md:col-start-5 md:row-start-1 md:mt-0 md:justify-end md:text-right md:text-body ${isEmpty ? "max-md:invisible" : ""}`}
    >
      <span
        className={
          hasCountdown
            ? "font-semibold text-ink md:whitespace-nowrap"
            : "text-balance md:whitespace-nowrap"
        }
        title={
          deadline === undefined
            ? undefined
            : (formatDeadlineNote(deadline, m) ?? deadline.title ?? m.deadline)
        }
      >
        {publication?.kind === "unknown" ? (
          <>
            <span className="hidden md:inline">{m.unknown}</span>
            <span className="md:hidden">{m.unknownDeadline}</span>
          </>
        ) : (
          contestEndLabel(m, props)
        )}
      </span>
      <DeadlineInfo inList now={now} state={publication} />
    </span>
  );
};

export const ContestTime = ({
  isLoading,
  ...props
}: ContestTimeProps & { readonly isLoading?: boolean }): JSX.Element => {
  if (isLoading === true) {
    return <ContestTimeSkeleton />;
  }
  // The contest's own end time is not a course deadline.
  const isContestEnd = props.deadline === undefined && props.endsAt !== undefined;
  return <ContestTimeValue {...props} publication={isContestEnd ? undefined : props.publication} />;
};
