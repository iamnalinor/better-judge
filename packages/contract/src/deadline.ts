export type Locale = "en" | "ru";
export type DateStyle = "full" | "long" | "short";
const formatter = (locale: Locale, zone?: string) =>
  new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ru-RU", {
    ...(zone !== undefined && { timeZone: zone }),
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
const moscow = "Europe/Moscow";
const deadlines = { ru: formatter("ru", moscow), en: formatter("en", moscow) };
function displayDate(ms: number, style: DateStyle, clock: Intl.DateTimeFormat): string {
  const parts = Object.fromEntries(clock.formatToParts(ms).map(({ type, value }) => [type, value]));
  const { day, month = "", year, hour, minute, second } = parts;
  const name = style === "short" ? month.slice(0, 3) : month;
  const date = style === "full" ? `${day} ${name} ${year}` : `${day} ${name}`;
  const time = style === "full" ? `${hour}:${minute}:${second}` : `${hour}:${minute}`;
  return `${date}, ${time}`;
}

export const formatDateTime = (ms: number, style: DateStyle, locale: Locale): string =>
  displayDate(ms, style, formatter(locale));
export function formatMoscowDeadline(ms: number, style: DateStyle, locale: Locale = "ru"): string {
  return `${displayDate(ms, style, deadlines[locale])} ${locale === "ru" ? "МСК" : "MSK"}`;
}
