import type { Locale } from "@better-judge/contract";

type FormatNumber = (value: number, digits?: number) => string;
export const numberFor = (locale: Locale): FormatNumber => {
  const formats = new Map<number, Intl.NumberFormat>();
  return (value, digits = 10) => {
    const cached = formats.get(digits);
    if (cached !== undefined) {
      return cached.format(value);
    }
    const formatter = new Intl.NumberFormat(locale, {
      maximumFractionDigits: digits,
      useGrouping: false,
    });
    formats.set(digits, formatter);
    return formatter.format(value);
  };
};
