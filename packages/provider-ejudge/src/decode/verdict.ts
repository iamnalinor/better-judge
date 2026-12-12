import type { Verdict } from "@better-judge/contract";

const standard = [
  "OK",
  "CE",
  "RT",
  "TL",
  "PE",
  "WA",
  "CF",
  "PT",
  "AC",
  "IG",
  "DQ",
  "PENDING",
  "ML",
  "SV",
  "ST",
  "WT",
  "PR",
  "RJ",
  "SK",
  "SY",
] as const;
const other: Readonly<Partial<Record<number, Exclude<Verdict["kind"], "unknown">>>> = {
  23: "SM",
  96: "RUN",
  97: "COMPILED",
  98: "COMPILING",
  99: "Q",
};
export function verdict(code: number): Verdict {
  const kind = standard[code] ?? other[code];
  return kind === undefined ? { kind: "unknown", code } : { kind };
}
