import type { LanguageId } from "../refs.ts";

export type Language = {
  readonly id: LanguageId;
  readonly shortName: string;
  readonly name: string;
  readonly sourceExtension?: string;
};
