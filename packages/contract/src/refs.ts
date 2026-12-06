export type InstanceRef = { readonly origin: string; readonly entryPath: string };
export type ContestRef = { readonly instance: InstanceRef; readonly contestId: string };

type Id<Name extends string> = string & { readonly [idBrand]: Name };
declare const idBrand: unique symbol;

export type ProblemId = Id<"Problem">;
export type RunId = Id<"Run">;
export type LanguageId = Id<"Language">;

export const problemId = (value: string): ProblemId => value as ProblemId;
export const runId = (value: string): RunId => value as RunId;
export const languageId = (value: string): LanguageId => value as LanguageId;
