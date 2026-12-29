const moscow = "Europe/Moscow";
const dateTime = new Intl.DateTimeFormat("ru-RU", {
  timeZone: moscow,
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** Absolute deadlines share one clock across native notes, course dates and penalty windows. */
export function formatMoscowDeadline(ms: number, style: "full" | "long" | "short"): string {
  const parts = Object.fromEntries(
    dateTime.formatToParts(ms).map(({ type, value }) => [type, value]),
  );
  const { day, month = "", year, hour, minute, second } = parts;
  const name = style === "short" ? month.slice(0, 3) : month;
  const date = style === "full" ? `${day} ${name} ${year}` : `${day} ${name}`;
  const time = style === "full" ? `${hour}:${minute}:${second}` : `${hour}:${minute}`;
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone === moscow ? "" : " МСК";
  return `${date}, ${time}${zone}`;
}
