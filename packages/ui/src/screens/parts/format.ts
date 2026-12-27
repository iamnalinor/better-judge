import type { DeadlineNote, Language, ProblemSummary, RunSummary } from "@better-judge/contract";

const MONTHS_SHORT = [
  "янв",
  "фев",
  "мар",
  "апр",
  "мая",
  "июн",
  "июл",
  "авг",
  "сен",
  "окт",
  "ноя",
  "дек",
] as const;

const MONTHS_FULL = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
] as const;

const pad2 = (value: number): string => String(value).padStart(2, "0");

/** Russian plural form selector (1 тест, 2 теста, 5 тестов). */
export const plural = (count: number, forms: readonly [string, string, string]): string => {
  const abs = Math.abs(Math.trunc(count));
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return forms[0];
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return forms[1];
  }
  return forms[2];
};

export const formatShortDate = (ms: number): string => {
  const date = new Date(ms);
  const month = MONTHS_SHORT[date.getMonth()] ?? "";
  return `${date.getDate()} ${month}, ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
};

const formatDayMonthTime = (ms: number): string => {
  const date = new Date(ms);
  const month = MONTHS_FULL[date.getMonth()] ?? "";
  return `${date.getDate()} ${month}, ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
};

export const formatFullDate = (ms: number): string => {
  const date = new Date(ms);
  const month = MONTHS_FULL[date.getMonth()] ?? "";
  return `${date.getDate()} ${month} ${date.getFullYear()}, ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
};

const dateStyles = { full: formatFullDate, long: formatDayMonthTime, short: formatShortDate };

export const formatDeadlineDate = (note: DeadlineNote, style: "full" | "long" | "short"): string =>
  note.formatDate?.(style) ?? dateStyles[style](note.at);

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

/** Formats an elapsed duration in Russian (e.g. "5 минут назад", "2 часа назад", "3 дня назад"). */
export const formatElapsedAgo = (targetMs: number, nowMs: number): string => {
  const diffMin = Math.max(0, Math.floor((nowMs - targetMs) / 60_000));
  if (diffMin < 60) {
    return `${diffMin} ${plural(diffMin, ["минуту", "минуты", "минут"])} назад`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    const remMin = diffMin % 60;
    const hoursPart = `${diffHours} ${plural(diffHours, ["час", "часа", "часов"])}`;
    return remMin > 0
      ? `${hoursPart} ${remMin} ${plural(remMin, ["минуту", "минуты", "минут"])} назад`
      : `${hoursPart} назад`;
  }
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} ${plural(diffDays, ["день", "дня", "дней"])} назад`;
};

/** Formats a future time remaining in Russian. */
export const formatTimeLeft = (targetMs: number, nowMs: number): string => {
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  if (diffSec < 24 * 3600) {
    return `осталось ${formatHms(diffSec)}`;
  }
  const diffDays = Math.floor(diffSec / (24 * 3600));
  return `через ${diffDays} ${plural(diffDays, ["день", "дня", "дней"])}`;
};

export const formatTimeMs = (timeMs: number | undefined): string => {
  if (timeMs === undefined) {
    return "—";
  }
  if (timeMs < 1000) {
    return `${Math.round(timeMs)} мс`;
  }
  const seconds = timeMs / 1000;
  return Number.isSafeInteger(seconds) ? `${seconds} с` : `${seconds.toFixed(2)} с`;
};

export const formatMemoryBytes = (bytes: number | undefined): string => {
  if (bytes === undefined) {
    return "—";
  }
  const mib = 1024 * 1024;
  if (bytes >= mib) {
    const value = bytes / mib;
    return Number.isSafeInteger(value) ? `${value} МБ` : `${value.toFixed(1)} МБ`;
  }
  const kib = bytes / 1024;
  return kib >= 1 ? `${Math.round(kib)} КБ` : `${bytes} Б`;
};

/** Keeps a hyphenated word on a single line. */
export const nonBreakingHyphen = (text: string): string => text.replaceAll("-", "-\u{2060}");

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
export const formatRunTime = (run: RunSummary): null | string => {
  if (run.timeMs === undefined) {
    return null;
  }
  const formatted = formatTimeMs(run.timeMs);
  return run.verdict.kind === "TL" || run.verdict.kind === "WT" ? `> ${formatted}` : formatted;
};

export const formatRunMemory = (run: RunSummary): null | string => {
  if (run.memoryBytes === undefined) {
    return null;
  }
  const formatted = formatMemoryBytes(run.memoryBytes);
  return run.verdict.kind === "ML" ? `> ${formatted}` : formatted;
};

/** Some eJudge builds publish placeholder long names even when the compiler short name is known. */
export const displayLanguageName = (language: Pick<Language, "name" | "shortName">): string =>
  /^Language \d+$/iu.test(language.name) ? language.shortName : language.name;
