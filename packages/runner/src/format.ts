import { type Execution, MAX_OUTPUT } from "./protocol.ts";

export function formatOutputOverflow(overflow: NonNullable<Execution["overflow"]>): string {
  const stream = overflow === "both" ? "stdout и stderr" : overflow;
  return `Превышен лимит на ${stream} (${formatBytes(MAX_OUTPUT)})`;
}

export function formatBytes(bytes: number): string {
  for (const [scale, unit] of [
    [1024 ** 3, "ГБ"],
    [1024 ** 2, "МБ"],
    [1024, "КБ"],
  ] as const) {
    if (bytes >= scale) {
      return `${(bytes / scale).toLocaleString("ru-RU", { maximumFractionDigits: 2 })} ${unit}`;
    }
  }
  return `${String(bytes)} байт`;
}
