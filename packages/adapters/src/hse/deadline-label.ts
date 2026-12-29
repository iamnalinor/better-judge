import { formatMoscowDeadline } from "@better-judge/contract";

const PENALTY_WINDOW_MS = 7 * 24 * 3600 * 1000;
const PENALTY_FIRST = "×0,75";
const PENALTY_SECOND = "×0,5";

const ONE_DAY_MS = 24 * 3600 * 1000;

const pad2 = (value: number): string => String(value).padStart(2, "0");

const formatHms = (remainingMs: number): string => {
  const total = Math.max(0, Math.ceil(remainingMs / 1000));
  return `${Math.floor(total / 3600)}:${pad2(Math.floor((total % 3600) / 60))}:${pad2(total % 60)}`;
};

/** Header label for HSE penalty windows; returns undefined before the deadline so BJ formats it normally. */
export const hseDeadlineHeaderLabel = (
  at: number,
  now: number = Date.now(),
): string | undefined => {
  if (now < at) {
    return undefined;
  }
  const lateLimit = at + PENALTY_WINDOW_MS;
  if (now >= lateLimit) {
    return `Загрузка со штрафом ${PENALTY_SECOND}`;
  }
  // The last day counts down like BJ's own "Осталось …", with the penalty tier spelled out.
  return lateLimit - now < ONE_DAY_MS
    ? `Осталось ${formatHms(lateLimit - now)} для загрузки со штрафом ${PENALTY_FIRST}`
    : `До ${formatMoscowDeadline(lateLimit, "long")} со штрафом ${PENALTY_FIRST}`;
};
