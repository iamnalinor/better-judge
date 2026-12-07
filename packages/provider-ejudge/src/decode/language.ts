import { z } from "zod";

import { type Language, languageId, type Toolchain } from "@better-judge/contract";

import { optional } from "../client/validation.ts";

function toolchain(short: string, name: string): Toolchain | undefined {
  if (/c#|objective.c|\bcsharp\b/iu.test(`${short} ${name}`)) {
    return undefined;
  }
  const hint = `${short} ${name}`.toLowerCase();
  const version = /\b\d+\.\d[\d.]*/u.exec(name)?.[0];
  const detail = optional("version", version);
  if (/\b(?:python|pypy)\d*/u.test(hint)) {
    return { family: "python", kind: hint.includes("pypy") ? "pypy" : "python", ...detail };
  }
  const isCpp = /c\+\+|g\+\+|clang\+\+|\bcpp/u.test(hint);
  if (!isCpp && !/\b(?:gcc|clang|gnu c|c)\b/u.test(hint)) {
    return undefined;
  }
  return { family: isCpp ? "cpp" : "c", kind: hint.includes("clang") ? "clang" : "gcc", ...detail };
}
export const compiler: z.ZodType<Language> = z
  .object({
    id: z.int().positive(),
    short_name: z.string(),
    long_name: z.string().optional(),
    src_sfx: z.string().optional(),
  })
  .loose()
  .transform((row) => ({
    id: languageId(String(row.id)),
    shortName: row.short_name,
    name: row.long_name ?? row.short_name,
    ...optional("sourceExtension", row.src_sfx),
    ...optional("toolchain", toolchain(row.short_name, row.long_name ?? "")),
  }));
