import type { Verdict } from "@better-judge/contract";

import { C_TEMPLATE, CODE_MUL, CODE_SUM, CODE_SWAP, V1, V2, V3 } from "./fixture-sources.ts";
import { type Judging, partialMaskResult } from "./judging.ts";
import { seededNumber } from "./seeded-number.ts";

export type SeedRun = {
  readonly no: number;
  readonly problemNo: number;
  readonly at: number;
  readonly kind: Exclude<Verdict["kind"], "unknown">;
  readonly source: string;
  readonly outcome?: Judging;
};

const from = (date: string): number => Date.parse(`${date}+03:00`);

const FAILURES: readonly SeedRun["kind"][] = ["WA", "WA", "CE", "TL", "RT", "WA", "PE"];

const olderRuns = (): readonly SeedRun[] => {
  const random = seededNumber(11);
  let at = from("2026-11-28T19:40:00");
  return Array.from({ length: 40 }, (_, index) => {
    const no = 40 - index;
    at -= (7 + random(90)) * 60_000;
    const problemNo = no === 40 || random(2) === 0 ? 3 : 9;
    const kind = no === 40 ? "OK" : (FAILURES[random(FAILURES.length)] ?? "WA");
    return { no, problemNo, at, kind, source: problemNo === 3 ? CODE_SUM : CODE_SWAP };
  }).toReversed();
};

const mainRuns: readonly SeedRun[] = [
  ...olderRuns(),
  { no: 41, problemNo: 9, at: from("2026-11-28T20:03:44"), kind: "PE", source: CODE_SWAP },
  { no: 42, problemNo: 9, at: from("2026-11-28T20:15:09"), kind: "AC", source: CODE_SWAP },
  { no: 43, problemNo: 14, at: from("2026-11-29T18:02:18"), kind: "TL", source: CODE_MUL },
  { no: 44, problemNo: 14, at: from("2026-11-29T19:40:12"), kind: "RJ", source: CODE_MUL },
  { no: 45, problemNo: 13, at: from("2026-11-30T21:58:31"), kind: "WA", source: V1 },
  { no: 46, problemNo: 13, at: from("2026-11-30T22:10:53"), kind: "CE", source: V2 },
  { no: 47, problemNo: 13, at: from("2026-11-30T23:41:07"), kind: "WA", source: V3 },
  {
    no: 48,
    problemNo: 16,
    outcome: partialMaskResult,
    at: from("2026-12-01T11:18:42"),
    kind: "PT",
    source:
      '#include <stdio.h>\n\nint main(void)\n{\n    unsigned x;\n    int k;\n    scanf("%u %d", &x, &k);\n    printf("%u\\n", x & (1u << k));\n    return 0;\n}\n',
  },
];

const otherRuns = (kinds: readonly SeedRun["kind"][], date: string): readonly SeedRun[] =>
  kinds.map((kind, index) => ({
    no: index + 1,
    problemNo: index + 1,
    at: from(date) + index * 47 * 60_000,
    kind,
    source: C_TEMPLATE.replace("    \n", '    printf("1\\n");\n'),
  }));

const SEEDS: Readonly<Record<string, readonly SeedRun[]>> = {
  "2401": mainRuns,
  "2404": otherRuns(["WA", "CE", "TL", "ML", "RT", "PE", "RJ", "DQ", "PT"], "2026-12-02T14:00:00"),
  "2400": otherRuns(["OK", "OK", "OK", "OK", "OK", "OK", "RJ"], "2026-11-18T18:00:00"),
  "2399": otherRuns(["OK", "OK", "AC", "OK", "OK"], "2026-11-04T18:00:00"),
  "2398": otherRuns(["OK", "OK", "OK"], "2026-10-20T18:00:00"),
};

export const seedRuns = (contestId: string): readonly SeedRun[] => SEEDS[contestId] ?? [];
