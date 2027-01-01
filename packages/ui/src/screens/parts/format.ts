import {
  type DateStyle,
  type DeadlineNote,
  formatDateTime,
  formatMoscowDeadline,
  type Language,
  type ProblemSummary,
  type RunSummary,
} from "@better-judge/contract";

import { type Messages, ru } from "../../i18n/messages.ts";

const WORD_JOINER = "\u{2060}";

const pad2 = (value: number): string => String(value).padStart(2, "0");
export const formatShortDate = (ms: number, m: Messages = ru): string =>
  formatDateTime(ms, "short", m.locale);
export const formatFullDate = (ms: number, m: Messages = ru): string =>
  formatDateTime(ms, "full", m.locale);
export const formatDeadlineDate = (
  note: DeadlineNote,
  style: DateStyle,
  m: Messages = ru,
): string => formatMoscowDeadline(note.at, style, m.locale);

export const formatDeadlineNote = (note: DeadlineNote, m: Messages): string | undefined =>
  note.note ?? (note.blocksSubmission === true ? m.submissionsClose : undefined);

export const formatHms = (seconds: number): string => {
  const clamped = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  return `${hours}:${pad2(minutes)}:${pad2(secs)}`;
};

export const formatMmSs = (seconds: number): string => {
  const clamped = Math.max(0, Math.floor(seconds));
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
};

export const formatElapsedAgo = (targetMs: number, nowMs: number, m: Messages = ru): string => {
  const minutes = Math.max(0, Math.floor((nowMs - targetMs) / 60_000));
  if (minutes < 60) {
    return m.ago(m.minutes(minutes));
  }
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) {
    return m.ago(m.days(Math.floor(hours / 24)));
  }
  const rest = minutes % 60;
  return m.ago(rest === 0 ? m.hours(hours) : `${m.hours(hours)} ${m.minutes(rest)}`);
};
export const formatTimeLeft = (targetMs: number, nowMs: number, m: Messages = ru): string => {
  const seconds = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  return seconds < 86_400
    ? m.timeLeft(formatHms(seconds))
    : m.inDays(m.days(Math.floor(seconds / 86_400)));
};
export const formatTimeMs = (timeMs: number | undefined, m: Messages = ru): string => {
  if (timeMs === undefined) {
    return "—";
  }
  return timeMs < 1000 ? m.milliseconds(Math.round(timeMs)) : m.seconds(m.number(timeMs / 1000, 2));
};
export const formatMemoryBytes = (bytes: number | undefined, m: Messages = ru): string => {
  if (bytes === undefined) {
    return "—";
  }
  if (bytes >= 1024 ** 2) {
    return m.megabytes(m.number(bytes / 1024 ** 2, 1));
  }
  return bytes >= 1024 ? m.kilobytes(m.number(bytes / 1024, 1)) : m.byteCount(bytes);
};

/** Keeps a hyphenated word on a single line. */
export const nonBreakingHyphen = (text: string): string =>
  text.replaceAll("-", () => `-${WORD_JOINER}`);

export const formatProblemLabel = (
  problem: ProblemSummary | undefined,
  fallbackId: string,
): string => {
  if (problem === undefined) {
    return fallbackId;
  }
  return problem.title === undefined || problem.title.length === 0
    ? problem.shortName
    : `${problem.shortName}. ${problem.title}`;
};
export const formatRunTime = (run: RunSummary, m: Messages = ru): null | string => {
  if (run.timeMs === undefined) {
    return null;
  }
  const formatted = formatTimeMs(run.timeMs, m);
  return run.verdict.kind === "TL" || run.verdict.kind === "WT" ? `> ${formatted}` : formatted;
};

export const formatRunMemory = (run: RunSummary, m: Messages = ru): null | string => {
  if (run.memoryBytes === undefined) {
    return null;
  }
  const formatted = formatMemoryBytes(run.memoryBytes, m);
  return run.verdict.kind === "ML" ? `> ${formatted}` : formatted;
};

/** Some eJudge builds publish placeholder long names even when the compiler short name is known. */
export const displayLanguageName = (language: Pick<Language, "name" | "shortName">): string =>
  /^Language \d+$/iu.test(language.name) ? language.shortName : language.name;
