/** Genitive month names, as in a date. */
const MONTHS = [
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

const moscowOffsetMs = 3 * 60 * 60 * 1000;

/** Course dates are published in MSK (UTC+03:00), including the end of each penalty period. */
export function formatMoscowDeadline(ms: number, style: "full" | "long" | "short"): string {
  const date = new Date(ms + moscowOffsetMs);
  const month = MONTHS[date.getUTCMonth()] ?? "";
  const name = style === "short" ? month.slice(0, 3) : month;
  const year = style === "full" ? ` ${date.getUTCFullYear()}` : "";
  const time = date.toISOString().slice(11, style === "full" ? 19 : 16);
  const zone =
    new Intl.DateTimeFormat().resolvedOptions().timeZone === "Europe/Moscow" ? "" : " МСК";
  return `${date.getUTCDate()} ${name}${year}, ${time}${zone}`;
}

export function parseMoscowDeadline(label: string): null | number {
  const match = /^(\d{1,2}) (\p{L}+) (\d{4}) (\d{1,2}):([0-5]\d) MSK$/iu.exec(label);
  if (match === null) {
    return null;
  }
  const [, day = "", month = "", year, rawHour = "", minute = ""] = match;
  const hour = Number(rawHour);
  if (hour > 23) {
    return null;
  }
  const monthNumber = MONTHS.findIndex((name) => name === month.toLowerCase()) + 1;
  if (monthNumber === 0) {
    return null;
  }
  // The source explicitly labels current course dates MSK (UTC+03:00).
  const at = Date.parse(
    `${year}-${String(monthNumber).padStart(2, "0")}-${day.padStart(2, "0")}T${rawHour.padStart(2, "0")}:${minute}:00+03:00`,
  );
  return new Date(at + moscowOffsetMs).getUTCDate() === Number(day) ? at : null;
}
